-- Connections, secrets and the browser: chapter 27 section 16, with the fields of chapter 27 section 19.
--
-- Foreign keys to the tables of other areas are in 0995_fks_connections.sql.
--
-- How a secret is stored (24 section 8). Each organization has one data key, wrapped by the master key, and
-- every secret of the organization is encrypted with it. The row's id and organization are bound into the
-- encryption, so the id of a row that holds a ciphertext is chosen by the program, before the insert. A
-- ciphertext column holds the nonce, the sealed bytes and the tag as one value.
--
-- A platform secret has no organization. Its row carries its own data key, wrapped by the master key: the
-- admin app has to encrypt a value that it may never read back, so it makes a fresh data key each time
-- instead of opening a stored one.

-- ---------------------------------------------------------------------------------------------------
-- connections: one connection to a provider. 02 section 4, 04 section 3, 21 section 16, 18b section 3.1.
-- ---------------------------------------------------------------------------------------------------
create table connections (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations (id) on delete cascade,
  -- The key of the connector, such as google_search_console. Connectors are code and arrive with a release,
  -- so the list is not repeated here.
  provider text not null constraint connections_provider_check check (provider ~ '^[a-z][a-z0-9_]*$'),
  -- The server, where one provider has many: a Mastodon instance. Empty everywhere else.
  host text not null default '',
  -- The group it is shown in on Connections.
  kind text not null
    constraint connections_kind_check check (kind in ('source', 'numbers', 'network', 'mail')),
  label text not null default '',
  -- The member it belongs to: the one who connected it, until changed. Told first when it is lost.
  owner_id uuid,

  credential_kind text not null
    constraint connections_credential_kind_check check (credential_kind in
      ('oauth', 'api_key', 'service_account', 'app_installation', 'app_password', 'none')),
  -- Where its credential lives: a row of connection_secrets, or the platform's own app at the provider, as
  -- for an installation of the GitHub App, where nothing of the customer's is stored.
  credential_place text not null default 'connection_secrets'
    constraint connections_credential_place_check
    check (credential_place in ('connection_secrets', 'provider_apps', 'none')),
  -- The provider's own id of what was connected: the installation, the account, the mailbox address.
  external_id text,
  external_name text,
  -- The access that was granted, in the provider's words.
  scopes text[] not null default '{}',
  -- A store connection starts read-only. A standing approval releases only through one that may write
  -- (11 section 4.1).
  can_write boolean not null default false,
  -- What works: {"reviews.read": {"state": "works"}, "traffic.read": {"state": "refused", "reason": "..."}}.
  capabilities jsonb not null default '{}'
    constraint connections_capabilities_check check (jsonb_typeof(capabilities) = 'object'),
  -- The properties, apps or repositories that were granted, and the refs of those that are read.
  granted_resources jsonb not null default '[]'
    constraint connections_granted_resources_check check (jsonb_typeof(granted_resources) = 'array'),
  selected_resources text[] not null default '{}',

  state text not null default 'connecting'
    constraint connections_state_check
    check (state in ('connecting', 'healthy', 'degraded', 'lost', 'paused', 'removed')),
  -- Why it is degraded or lost, in the provider's words. Never a credential.
  state_reason text,
  state_at timestamptz not null default app.now(),

  -- The provider's consent: a hash of the state parameter, and when an unfinished consent is given up. The
  -- rest of what finishes it is a row of connection_secrets in the slot 'consent'. Set for a reconnect too.
  consent_state_hash bytea unique,
  consent_expires_at timestamptz,
  connected_at timestamptz,
  connected_by uuid,
  reconnected_at timestamptz,
  reconnected_by uuid,

  -- The hourly check. After a refusal the second try is 5 minutes later, and two refusals make it lost.
  last_checked_at timestamptz,
  last_ok_at timestamptz,
  next_check_at timestamptz,
  first_refused_at timestamptz,
  last_error text,
  -- The provider asked us to wait until then.
  slowed_until timestamptz,
  -- How much of the provider's quota is used, as last read. Over 80% it is degraded.
  quota jsonb constraint connections_quota_check check (jsonb_typeof(quota) = 'object'),
  quota_read_at timestamptz,
  last_used_at timestamptz,
  last_used_run_id uuid,

  -- When its access ends, where that is known: a token's expiry, a key's date, a consent that must be given
  -- again. Counted in "Runs alone until" (28 section 6), unless the platform can renew it itself.
  access_ends_at timestamptz,
  renews_itself boolean not null default false,
  -- When the task to reconnect was queued, two days before that end.
  lapse_task_at timestamptz,

  paused_at timestamptz,
  paused_by uuid,
  paused_via_login_id uuid,
  removed_at timestamptz,
  removed_by uuid,
  removed_via_login_id uuid,
  created_at timestamptz not null default app.now(),
  updated_at timestamptz not null default app.now(),
  constraint connections_org_id_key unique (org_id, id),
  constraint connections_owner_fkey foreign key (org_id, owner_id)
    references memberships (org_id, id) on delete set null (owner_id),
  constraint connections_connected_by_fkey foreign key (org_id, connected_by)
    references memberships (org_id, id) on delete set null (connected_by),
  constraint connections_reconnected_by_fkey foreign key (org_id, reconnected_by)
    references memberships (org_id, id) on delete set null (reconnected_by),
  constraint connections_paused_by_fkey foreign key (org_id, paused_by)
    references memberships (org_id, id) on delete set null (paused_by),
  constraint connections_removed_by_fkey foreign key (org_id, removed_by)
    references memberships (org_id, id) on delete set null (removed_by),
  constraint connections_connecting_check check (state <> 'connecting' or consent_expires_at is not null),
  constraint connections_connected_check
    check (state in ('connecting', 'removed') or connected_at is not null),
  constraint connections_paused_check check (state <> 'paused' or paused_at is not null),
  constraint connections_removed_check check ((state = 'removed') = (removed_at is not null)),
  constraint connections_credential_check check ((credential_kind = 'none') = (credential_place = 'none'))
);
-- The same thing at one provider is connected once.
create unique index connections_external_key on connections (org_id, provider, host, external_id)
  where external_id is not null and state not in ('connecting', 'removed');
create index connections_state_idx on connections (org_id, state);
create index connections_owner_idx on connections (org_id, owner_id);
create index connections_check_due_idx on connections (org_id, next_check_at)
  where state in ('healthy', 'degraded');
create index connections_consent_due_idx on connections (org_id, consent_expires_at)
  where consent_expires_at is not null;
create index connections_ends_idx on connections (org_id, access_ends_at)
  where access_ends_at is not null and state <> 'removed';
-- A webhook of a provider names its own id and no organization.
create index connections_provider_idx on connections (provider, external_id) where state <> 'removed';
create index connections_run_idx on connections (org_id, last_used_run_id) where last_used_run_id is not null;
comment on table connections is 'One connection to a provider';
select app.shape_org('connections');

-- ---------------------------------------------------------------------------------------------------
-- connection_secrets: one write-only secret of a customer. 24 section 8, 27 sections 17 and 22.
-- Most are a provider's token. The signing secret of a webhook and the header of a trace destination are
-- rows here too, and webhooks and trace_destinations point at them. No route returns the value.
-- ---------------------------------------------------------------------------------------------------
create table connection_secrets (
  -- Bound into the encryption, so it is always given.
  id uuid primary key,
  org_id uuid not null references organizations (id) on delete cascade,
  used_for text not null default 'connection'
    constraint connection_secrets_used_for_check
    check (used_for in ('connection', 'webhook_signing', 'trace_header')),
  connection_id uuid,
  -- Which credential of the connection it is:
  --   read     what it was connected with
  --   write    the wider credential a person adds later, such as a second App Store key (11 section 4.1)
  --   member   one member's own authorization, so that a reply goes out in their name (12 section 4.1)
  --   consent  what an unfinished consent needs to be finished. Deleted when it is
  slot text
    constraint connection_secrets_slot_check check (slot in ('read', 'write', 'member', 'consent')),
  membership_id uuid,
  -- What a person sees of it, beside the two dates.
  label text not null default '',
  -- Encrypted with the organization's data key (org_keys).
  ciphertext bytea not null constraint connection_secrets_ciphertext_check check (octet_length(ciphertext) > 0),
  -- When the token inside it ends, so that it is renewed in time.
  expires_at timestamptz,
  set_at timestamptz not null default app.now(),
  -- Empty: the platform renewed it.
  set_by uuid,
  last_used_at timestamptz,
  created_at timestamptz not null default app.now(),
  updated_at timestamptz not null default app.now(),
  constraint connection_secrets_org_id_key unique (org_id, id),
  constraint connection_secrets_connection_fkey foreign key (org_id, connection_id)
    references connections (org_id, id) on delete cascade,
  constraint connection_secrets_membership_fkey foreign key (org_id, membership_id)
    references memberships (org_id, id) on delete cascade,
  constraint connection_secrets_set_by_fkey foreign key (org_id, set_by)
    references memberships (org_id, id) on delete set null (set_by),
  constraint connection_secrets_connection_check
    check ((used_for = 'connection') = (connection_id is not null) and (used_for = 'connection') = (slot is not null)),
  constraint connection_secrets_member_check
    check ((slot is not distinct from 'member') = (membership_id is not null))
);
-- One credential in each slot of a connection, and one for each member. A new token replaces the value.
create unique index connection_secrets_slot_key on connection_secrets (org_id, connection_id, slot, membership_id)
  nulls not distinct where used_for = 'connection';
create index connection_secrets_membership_idx on connection_secrets (org_id, membership_id)
  where membership_id is not null;
create index connection_secrets_expires_idx on connection_secrets (org_id, expires_at) where expires_at is not null;
comment on table connection_secrets is 'A customer''s provider token';
select app.shape_secret('connection_secrets');

-- ---------------------------------------------------------------------------------------------------
-- org_keys: the data key of one organization, wrapped by the master key. 24 section 8.
-- Wrapped again when the master key changes, once a year. No secret is encrypted again then.
-- ---------------------------------------------------------------------------------------------------
create table org_keys (
  org_id uuid primary key references organizations (id) on delete cascade,
  wrapped_key bytea not null constraint org_keys_wrapped_key_check check (octet_length(wrapped_key) > 0),
  -- The name of the master key that wrapped it. During the yearly change two are in use.
  master_key_id text not null constraint org_keys_master_key_id_check check (master_key_id <> ''),
  wrapped_at timestamptz not null default app.now(),
  created_at timestamptz not null default app.now(),
  updated_at timestamptz not null default app.now()
);
create index org_keys_master_key_idx on org_keys (master_key_id);
comment on table org_keys is 'One organization''s data key, wrapped by the master key';
select app.shape_secret('org_keys');

-- ---------------------------------------------------------------------------------------------------
-- runners: one enrolled machine. 02 section 4, 24 section 11, 18b sections 3.2 and 5.6.
-- The row is made with the one-time code. The runner that brings the code binds its public key to it.
-- ---------------------------------------------------------------------------------------------------
create table runners (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations (id) on delete cascade,
  label text not null constraint runners_label_check check (label <> ''),
  -- enrolling: its code was made and not used yet. revoked: its key is refused from then on, and enrolling
  -- the machine again makes another row. Online or off is not a state: it follows from the dates below.
  state text not null default 'enrolling'
    constraint runners_state_check check (state in ('enrolling', 'enrolled', 'revoked')),
  -- The hash of the one-time code, which lasts 10 minutes. Emptied when it is used.
  enroll_code_hash bytea unique,
  enroll_expires_at timestamptz,
  enroll_started_by uuid,
  enrolled_at timestamptz,
  -- The public half of the key pair the machine made.
  public_key bytea unique,

  image_kind text constraint runners_image_kind_check check (image_kind in ('container', 'vm')),
  version text,
  -- The signed release it runs, and what its own check of the signature said.
  release_digest text,
  release_key_id text,
  signature_ok boolean,
  release_installed_at timestamptz,
  update_channel text not null default 'stable'
    constraint runners_update_channel_check check (update_channel in ('stable', 'early', 'pinned')),
  -- The last update it tried: the version, when, and whether it stayed or went back to the one before.
  last_update jsonb constraint runners_last_update_check check (jsonb_typeof(last_update) = 'object'),

  last_seen_at timestamptz,
  online_since timestamptz,
  -- After 5 minutes offline its accounts work from their cloud profile (21 section 14.1).
  offline_since timestamptz,
  -- When it was off in the last 28 days, for the picture of its heartbeats: [{"from": ..., "until": ...}].
  offline_periods jsonb not null default '[]'
    constraint runners_offline_periods_check check (jsonb_typeof(offline_periods) = 'array'),
  -- What it reports of itself. Labels and health, never what is on the machine.
  health jsonb not null default '{}'
    constraint runners_health_check check (jsonb_typeof(health) = 'object'),
  round_trip_ms integer constraint runners_round_trip_ms_check check (round_trip_ms >= 0),
  -- A runner seen from a new address raises an alert.
  last_address inet,

  -- The platform team gives it no work, and the customer sees why.
  refused_at timestamptz,
  refused_by uuid references identities (id),
  refused_reason text,
  revoked_at timestamptz,
  revoked_by uuid,
  revoked_via_login_id uuid,
  created_at timestamptz not null default app.now(),
  updated_at timestamptz not null default app.now(),
  constraint runners_org_id_key unique (org_id, id),
  constraint runners_enroll_started_by_fkey foreign key (org_id, enroll_started_by)
    references memberships (org_id, id) on delete set null (enroll_started_by),
  constraint runners_revoked_by_fkey foreign key (org_id, revoked_by)
    references memberships (org_id, id) on delete set null (revoked_by),
  constraint runners_enrolling_check
    check ((state = 'enrolling') = (enroll_code_hash is not null) and (state <> 'enrolling' or enroll_expires_at is not null)),
  constraint runners_enrolled_check
    check (state <> 'enrolled' or (public_key is not null and enrolled_at is not null)),
  constraint runners_online_check check (online_since is null or offline_since is null),
  constraint runners_refused_check check (refused_at is null or coalesce(refused_reason, '') <> ''),
  constraint runners_revoked_check check ((state = 'revoked') = (revoked_at is not null))
);
create index runners_org_idx on runners (org_id, state);
create index runners_seen_idx on runners (org_id, last_seen_at) where state = 'enrolled';
create index runners_enroll_due_idx on runners (org_id, enroll_expires_at) where state = 'enrolling';
create index runners_refused_by_idx on runners (refused_by) where refused_by is not null;
comment on table runners is 'One enrolled machine';
select app.shape_org('runners', admin_read => 'all', admin_write => 'named');

-- ---------------------------------------------------------------------------------------------------
-- browser_profiles: one profile of one account in one place. 02 section 4, 04 section 7.1, 21 section
-- 14.1, 24 section 10. Made by a sign-in in its place, and never copied or moved.
-- A cloud profile's file is in the broker's volume and in no backup. A runner's stays on the machine.
-- ---------------------------------------------------------------------------------------------------
create table browser_profiles (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations (id) on delete cascade,
  account_id uuid not null,
  place text not null constraint browser_profiles_place_check check (place in ('cloud', 'runner')),
  runner_id uuid,
  state text not null default 'signing_in'
    constraint browser_profiles_state_check check (state in ('signing_in', 'ready', 'needs_sign_in')),
  state_reason text,
  state_at timestamptz not null default app.now(),
  -- The origins it is signed in to. A write on one of them needs a person release (24 section 10).
  signed_in_origins text[] not null default '{}',
  -- Cloud only: the file in the broker's volume, and its key, wrapped with the organization's data key.
  file_key text,
  wrapped_key bytea,
  -- One higher at each write-back. A session writes back only over the revision it was copied from, unless
  -- it completed a sign-in itself, so a stale session never replaces fresher cookies.
  revision bigint not null default 0 constraint browser_profiles_revision_check check (revision >= 0),
  -- Empty: it was never signed in, and it is removed when its first sign-in lapses.
  signed_in_at timestamptz,
  signed_in_by uuid,
  last_used_at timestamptz,
  -- The last short visit that kept its sign-in alive, and when the next is due (28 section 5).
  kept_alive_at timestamptz,
  keep_alive_due_at timestamptz,
  -- When its sign-in is expected to lapse, where the site sets a date. Counted in "Runs alone until".
  sign_in_ends_at timestamptz,
  created_at timestamptz not null default app.now(),
  updated_at timestamptz not null default app.now(),
  constraint browser_profiles_org_id_key unique (org_id, id),
  -- At most one for an account in each place: the cloud, or one runner.
  constraint browser_profiles_place_key unique nulls not distinct (org_id, account_id, place, runner_id),
  constraint browser_profiles_runner_fkey foreign key (org_id, runner_id)
    references runners (org_id, id) on delete cascade,
  constraint browser_profiles_signed_in_by_fkey foreign key (org_id, signed_in_by)
    references memberships (org_id, id) on delete set null (signed_in_by),
  constraint browser_profiles_runner_check check ((place = 'runner') = (runner_id is not null)),
  constraint browser_profiles_file_check
    check ((file_key is null) = (wrapped_key is null) and (place = 'cloud' or file_key is null)),
  constraint browser_profiles_ready_check
    check (state <> 'ready' or (signed_in_at is not null and (place = 'runner' or file_key is not null)))
);
create index browser_profiles_runner_idx on browser_profiles (org_id, runner_id) where runner_id is not null;
create index browser_profiles_keep_alive_idx on browser_profiles (org_id, keep_alive_due_at) where state = 'ready';
create index browser_profiles_ends_idx on browser_profiles (org_id, sign_in_ends_at)
  where sign_in_ends_at is not null and state = 'ready';
comment on table browser_profiles is 'One profile of one account in one place';
select app.shape_org('browser_profiles');
select app.mark_walled('browser_profiles');

create function app.keep_profile_place() returns trigger
language plpgsql as $$
begin
  raise exception 'A browser profile is never moved. Another place means a fresh sign-in there'
    using errcode = 'check_violation';
end
$$;
create trigger keep_profile_place before update on browser_profiles for each row
  when (old.place <> new.place or old.runner_id is distinct from new.runner_id or old.account_id <> new.account_id)
  execute function app.keep_profile_place();

-- ---------------------------------------------------------------------------------------------------
-- browser_sessions: one browser session. 02 section 4, 21 section 14, 24 section 10, 18b section 3.3.
-- ---------------------------------------------------------------------------------------------------
create table browser_sessions (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations (id) on delete cascade,
  --   open_web    no sign-in, and no private data
  --   signed_in   carries one account's profile
  --   sign_in     a person signs in and the profile of that place is made (sign_in_at)
  --   keep_alive  a short visit before a sign-in would lapse, with no write
  kind text not null
    constraint browser_sessions_kind_check check (kind in ('open_web', 'signed_in', 'sign_in', 'keep_alive')),
  task_id uuid,
  product_id uuid,
  run_id uuid,
  account_id uuid,
  profile_id uuid,
  -- The revision of the profile it was copied from.
  profile_revision bigint,
  -- What the Operator was asked to do.
  goal text not null default '',
  -- The only addresses it may open. Set by the engine for the task, and never widened.
  allow_list text[] not null constraint browser_sessions_allow_list_check check (cardinality(allow_list) > 0),
  -- The approval whose exact payload it carries out.
  approval_id uuid,
  -- Not before this: when a released write may leave.
  start_after timestamptz,

  -- Where it ran. Empty while it waits, except for a sign-in, which names its place. Fixed when it starts.
  place text constraint browser_sessions_place_check check (place in ('cloud', 'runner')),
  runner_id uuid,
  -- Set when it runs in the cloud because the runner is off: since when the runner was.
  runner_offline_since timestamptz,

  state text not null default 'queued'
    constraint browser_sessions_state_check check (state in
      ('queued', 'starting', 'running', 'handoff', 'closing', 'finished', 'stopped', 'failed')),
  -- What a queued session waits for.
  waits_for text
    constraint browser_sessions_waits_for_check
    check (waits_for in ('account', 'runner', 'cloud_slot', 'switch', 'start_after')),
  queued_at timestamptz not null default app.now(),
  starting_at timestamptz,
  running_at timestamptz,
  -- 15 minutes of work. Moved on by the length of each hand-off, because it does not run while held.
  deadline_at timestamptz,
  last_progress_at timestamptz,
  closing_at timestamptz,
  ended_at timestamptz,
  -- Set when it begins to close: whether it will be finished or stopped, and why.
  ends_as text constraint browser_sessions_ends_as_check check (ends_as in ('finished', 'stopped')),
  end_reason text
    constraint browser_sessions_end_reason_check check (end_reason in (
      'goal_met', 'operator_closed', 'waits_for_approval',
      'person_stopped', 'no_progress', 'deadline', 'budget', 'switch', 'task_cancelled',
      'handoff_lapsed', 'person_idle',
      'pass_refused', 'profile_not_opened', 'browser_not_started', 'signed_out', 'crashed', 'place_lost')),
  end_detail text,
  needs_fresh_sign_in boolean not null default false,

  -- The pass that opens it: good for 60 seconds and one use (24 section 11).
  pass_id uuid unique,
  pass_key_id text,
  pass_expires_at timestamptz,
  pass_used_at timestamptz,

  -- Counted over 28 days for each account and profile, which is longer than events are kept.
  challenge_count integer not null default 0
    constraint browser_sessions_challenge_count_check check (challenge_count >= 0),
  codes_from_authenticator integer not null default 0
    constraint browser_sessions_codes_from_authenticator_check check (codes_from_authenticator >= 0),
  codes_from_mailbox integer not null default 0
    constraint browser_sessions_codes_from_mailbox_check check (codes_from_mailbox >= 0),
  step_count integer not null default 0 constraint browser_sessions_step_count_check check (step_count >= 0),
  blocked_count integer not null default 0
    constraint browser_sessions_blocked_count_check check (blocked_count >= 0),
  cost_micros bigint not null default 0 constraint browser_sessions_cost_micros_check check (cost_micros >= 0),

  -- Empty: a supervisor or a job.
  opened_by uuid,
  opened_via_login_id uuid,
  closed_by uuid,
  closed_via_login_id uuid,
  created_at timestamptz not null default app.now(),
  updated_at timestamptz not null default app.now(),
  constraint browser_sessions_org_id_key unique (org_id, id),
  constraint browser_sessions_profile_fkey foreign key (org_id, profile_id)
    references browser_profiles (org_id, id) on delete set null (profile_id),
  constraint browser_sessions_runner_fkey foreign key (org_id, runner_id) references runners (org_id, id),
  constraint browser_sessions_opened_by_fkey foreign key (org_id, opened_by)
    references memberships (org_id, id) on delete set null (opened_by),
  constraint browser_sessions_closed_by_fkey foreign key (org_id, closed_by)
    references memberships (org_id, id) on delete set null (closed_by),
  constraint browser_sessions_account_check
    check ((kind = 'open_web') = (account_id is null) and (kind <> 'open_web' or profile_id is null)),
  constraint browser_sessions_runner_check
    check ((place is not distinct from 'runner') = (runner_id is not null)),
  constraint browser_sessions_placed_check
    check (place is not null or (kind <> 'sign_in' and state in ('queued', 'stopped', 'failed'))),
  constraint browser_sessions_waits_check check (waits_for is null or state = 'queued'),
  constraint browser_sessions_closing_check check (state <> 'closing' or ends_as is not null),
  constraint browser_sessions_ended_check
    check ((state in ('finished', 'stopped', 'failed')) = (ended_at is not null)),
  constraint browser_sessions_reason_check
    check (state not in ('closing', 'stopped', 'failed') or end_reason is not null)
);
-- The lock on the account: one live session, across the cloud and every runner (D46, D58).
create unique index browser_sessions_account_lock on browser_sessions (org_id, account_id)
  where account_id is not null and state in ('starting', 'running', 'handoff', 'closing');
create index browser_sessions_newest_idx on browser_sessions (org_id, created_at desc);
create index browser_sessions_state_idx on browser_sessions (org_id, state, created_at desc);
create index browser_sessions_queue_idx on browser_sessions (org_id, queued_at) where state = 'queued';
create index browser_sessions_deadline_idx on browser_sessions (org_id, deadline_at) where state = 'running';
create index browser_sessions_cloud_slots_idx on browser_sessions (place)
  where state in ('starting', 'running', 'handoff', 'closing');
create index browser_sessions_account_idx on browser_sessions (org_id, account_id, created_at desc);
create index browser_sessions_profile_idx on browser_sessions (org_id, profile_id, created_at desc);
create index browser_sessions_runner_idx on browser_sessions (org_id, runner_id, created_at desc);
create index browser_sessions_task_idx on browser_sessions (org_id, task_id);
create index browser_sessions_product_idx on browser_sessions (org_id, product_id);
create index browser_sessions_run_idx on browser_sessions (org_id, run_id);
create index browser_sessions_approval_idx on browser_sessions (org_id, approval_id) where approval_id is not null;
comment on table browser_sessions is 'One browser session';
select app.shape_org('browser_sessions');

create function app.keep_session_fixed() returns trigger
language plpgsql as $$
begin
  if old.allow_list <> new.allow_list then
    raise exception 'The allow-list of a session is set when it is opened' using errcode = 'check_violation';
  end if;
  raise exception 'A session that has started is never moved' using errcode = 'check_violation';
end
$$;
create trigger keep_session_fixed before update on browser_sessions for each row
  when (old.allow_list <> new.allow_list or (old.state <> 'queued'
    and (old.place is distinct from new.place or old.runner_id is distinct from new.runner_id)))
  execute function app.keep_session_fixed();

-- ---------------------------------------------------------------------------------------------------
-- vault_entries: one sign-in secret of one account in one place. 02 section 4, 24 sections 8 and 10.1.
-- For the cloud the row holds a box that was sealed in the person's page to the broker's public key, and the
-- API cannot open it. The login name is inside the box with the password. For a runner the box went to the
-- machine, and the row is its label only (D47). A code is never a field of any table.
-- ---------------------------------------------------------------------------------------------------
create table vault_entries (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations (id) on delete cascade,
  account_id uuid not null,
  place text not null constraint vault_entries_place_check check (place in ('cloud', 'runner')),
  runner_id uuid,
  kind text not null constraint vault_entries_kind_check check (kind in ('password', 'totp_seed')),
  label text not null constraint vault_entries_label_check check (label <> ''),
  -- The only origin into whose pages it is typed.
  origin text not null constraint vault_entries_origin_check check (origin ~ '^https?://[^/]+$'),
  sealed_value bytea,
  -- The key of the broker or the runner it was sealed to.
  sealed_to_key_id text not null constraint vault_entries_sealed_to_key_id_check check (sealed_to_key_id <> ''),
  set_at timestamptz not null default app.now(),
  set_by uuid,
  last_used_at timestamptz,
  created_at timestamptz not null default app.now(),
  updated_at timestamptz not null default app.now(),
  constraint vault_entries_org_id_key unique (org_id, id),
  constraint vault_entries_entry_key
    unique nulls not distinct (org_id, account_id, origin, kind, place, runner_id),
  constraint vault_entries_runner_fkey foreign key (org_id, runner_id)
    references runners (org_id, id) on delete cascade,
  constraint vault_entries_set_by_fkey foreign key (org_id, set_by)
    references memberships (org_id, id) on delete set null (set_by),
  constraint vault_entries_runner_check check ((place = 'runner') = (runner_id is not null)),
  constraint vault_entries_sealed_check
    check ((place = 'cloud') = (sealed_value is not null) and octet_length(sealed_value) is distinct from 0)
);
create index vault_entries_runner_idx on vault_entries (org_id, runner_id) where runner_id is not null;
comment on table vault_entries is 'One sign-in secret of one account in one place, sealed to who types it';
select app.shape_secret('vault_entries');

-- ---------------------------------------------------------------------------------------------------
-- recordings: the recording of one session, with its action log. 02 section 4, 24 section 10, 18b
-- section 3.3. The file is in R2 under the organization's prefix, or on the runner that made it.
-- When it is deleted the row stays, without the file and the log, and reads "no longer kept".
-- ---------------------------------------------------------------------------------------------------
create table recordings (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations (id) on delete cascade,
  session_id uuid not null,
  place text not null constraint recordings_place_check check (place in ('cloud', 'runner')),
  runner_id uuid,
  state text not null default 'recording'
    constraint recordings_state_check check (state in ('recording', 'stored', 'lost', 'deleted')),
  -- Its key in R2, or its name on the runner.
  file_key text,
  size_bytes bigint constraint recordings_size_bytes_check check (size_bytes >= 0),
  duration_ms bigint constraint recordings_duration_ms_check check (duration_ms >= 0),
  started_at timestamptz not null default app.now(),
  ended_at timestamptz,
  -- Each step: when, who, what, on which element, where, how it ended, the cost, and a frame. A vault fill
  -- says "filled the entry" and a code its source. Never a value and never a code.
  action_log jsonb not null default '[]'
    constraint recordings_action_log_check check (jsonb_typeof(action_log) = 'array'),
  -- Where there are no frames, and why: a vault fill, a code, a person at the keyboard.
  gaps jsonb not null default '[]' constraint recordings_gaps_check check (jsonb_typeof(gaps) = 'array'),
  -- 30 days after it ends, or sooner where the organization shortened that.
  kept_until timestamptz,
  deleted_at timestamptz,
  -- Empty on a deleted one: its time had passed.
  deleted_by uuid,
  deleted_via_login_id uuid,
  created_at timestamptz not null default app.now(),
  updated_at timestamptz not null default app.now(),
  constraint recordings_org_id_key unique (org_id, id),
  constraint recordings_session_key unique (org_id, session_id),
  constraint recordings_session_fkey foreign key (org_id, session_id)
    references browser_sessions (org_id, id) on delete cascade,
  constraint recordings_runner_fkey foreign key (org_id, runner_id) references runners (org_id, id),
  constraint recordings_deleted_by_fkey foreign key (org_id, deleted_by)
    references memberships (org_id, id) on delete set null (deleted_by),
  constraint recordings_runner_check check ((place = 'runner') = (runner_id is not null)),
  constraint recordings_stored_check
    check (state <> 'stored' or (file_key is not null and ended_at is not null and kept_until is not null)),
  constraint recordings_deleted_check
    check ((state = 'deleted') = (deleted_at is not null)
      and (state <> 'deleted' or (file_key is null and action_log = '[]'::jsonb)))
);
create index recordings_runner_idx on recordings (org_id, runner_id) where runner_id is not null;
create index recordings_expired_idx on recordings (org_id, kept_until) where state <> 'deleted';
comment on table recordings is 'The recording of one session, with its action log';
select app.shape_org('recordings');
select app.mark_walled('recordings');

-- ---------------------------------------------------------------------------------------------------
-- handoffs: one step that waits for a person. 02 section 4, 21 section 14, 24 section 10.
-- Nothing a person types in a hand-off is a field here or anywhere.
-- ---------------------------------------------------------------------------------------------------
create table handoffs (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations (id) on delete cascade,
  session_id uuid not null,
  reason text not null
    constraint handoffs_reason_check check (reason in (
      -- A person signs in: the first sign-in of a profile, a fresh one, or sign-in by the platform is off.
      'sign_in', 'sms_code', 'captcha', 'device_approval', 'passkey',
      -- The account's code source does not cover this code, or the site refused it twice.
      'code_without_source', 'code_refused',
      -- The page asks for something that is not in the approved payload.
      'outside_payload')),
  -- What the page asks, in plain words.
  detail text not null default '',
  -- The origin of the page.
  origin text,
  -- Which try this is, of 3: the task's handoff_tries plus one.
  try_number integer not null default 1 constraint handoffs_try_number_check check (try_number >= 1),
  state text not null default 'open'
    constraint handoffs_state_check check (state in ('open', 'taken', 'returned', 'lapsed', 'cancelled')),
  opened_at timestamptz not null default app.now(),
  -- 60 minutes after it was opened.
  lapses_at timestamptz not null,
  -- When each reminder went out, and when the next is due: after 5 minutes and after 20.
  reminded_at timestamptz[] not null default '{}',
  next_reminder_at timestamptz,
  -- The member named with browser.handoff_assign. Any member who may take it still can.
  assigned_to uuid,
  assigned_by uuid,
  assigned_via_login_id uuid,
  assigned_at timestamptz,
  taken_by uuid,
  taken_at timestamptz,
  -- When the person last typed or moved the pointer. After 10 idle minutes it lapses.
  last_input_at timestamptz,
  ended_at timestamptz,
  created_at timestamptz not null default app.now(),
  updated_at timestamptz not null default app.now(),
  constraint handoffs_org_id_key unique (org_id, id),
  constraint handoffs_session_fkey foreign key (org_id, session_id)
    references browser_sessions (org_id, id) on delete cascade,
  constraint handoffs_assigned_to_fkey foreign key (org_id, assigned_to)
    references memberships (org_id, id) on delete set null (assigned_to),
  constraint handoffs_assigned_by_fkey foreign key (org_id, assigned_by)
    references memberships (org_id, id) on delete set null (assigned_by),
  constraint handoffs_taken_by_fkey foreign key (org_id, taken_by)
    references memberships (org_id, id) on delete set null (taken_by),
  constraint handoffs_taken_check check (state not in ('taken', 'returned') or taken_at is not null),
  constraint handoffs_reminder_check check (state = 'open' or next_reminder_at is null),
  constraint handoffs_ended_check
    check ((state in ('returned', 'lapsed', 'cancelled')) = (ended_at is not null))
);
create unique index handoffs_one_open_idx on handoffs (org_id, session_id) where state in ('open', 'taken');
create index handoffs_session_idx on handoffs (org_id, session_id);
create index handoffs_newest_idx on handoffs (org_id, opened_at desc);
create index handoffs_assigned_to_idx on handoffs (org_id, assigned_to) where assigned_to is not null;
create index handoffs_lapse_due_idx on handoffs (org_id, lapses_at) where state = 'open';
create index handoffs_idle_due_idx on handoffs (org_id, last_input_at) where state = 'taken';
create index handoffs_reminder_due_idx on handoffs (org_id, next_reminder_at) where next_reminder_at is not null;
comment on table handoffs is 'One step that waits for a person';
select app.shape_org('handoffs');

-- ---------------------------------------------------------------------------------------------------
-- provider_apps: the platform's own app credentials at one provider. 02 section 4, 24 section 8, 18b
-- section 5.7. A row for each connector, made by the seed of the release that brings it, and for each server
-- of a provider that has many. No credential: each customer brings their own access.
-- ---------------------------------------------------------------------------------------------------
create table provider_apps (
  id uuid primary key default gen_random_uuid(),
  -- The connector's key, as in connections.provider, or the name of an app that several connectors share.
  provider text not null constraint provider_apps_provider_check check (provider ~ '^[a-z][a-z0-9_]*$'),
  host text not null default '',
  name text not null constraint provider_apps_name_check check (name <> ''),
  -- The credential, encrypted with the data key of this row. A change keeps the one before for 24 hours.
  ciphertext bytea constraint provider_apps_ciphertext_check check (octet_length(ciphertext) > 0),
  wrapped_key bytea,
  master_key_id text,
  set_at timestamptz,
  set_by uuid references identities (id),
  previous_ciphertext bytea,
  previous_wrapped_key bytea,
  previous_master_key_id text,
  previous_until timestamptz,

  -- connector.disable and connector.enable. While it is off its collectors and senders wait.
  is_enabled boolean not null default true,
  switched_at timestamptz,
  switched_by uuid references identities (id),
  switched_reason text,

  health text not null default 'unknown'
    constraint provider_apps_health_check check (health in ('unknown', 'answering', 'failing')),
  health_detail text,
  last_checked_at timestamptz,
  last_check_ms integer constraint provider_apps_last_check_ms_check check (last_check_ms >= 0),
  -- The checks of the last days: [{"day": ..., "checks": ..., "failures": [...]}].
  recent_checks jsonb not null default '[]'
    constraint provider_apps_recent_checks_check check (jsonb_typeof(recent_checks) = 'array'),
  -- Each quota with its limit, what is used and when it starts again, and which organizations use it most.
  quota_use jsonb not null default '[]'
    constraint provider_apps_quota_use_check check (jsonb_typeof(quota_use) = 'array'),
  quota_read_at timestamptz,
  -- How the quota is shared between the organizations (connector.quota_set). Empty: first come, first served.
  quota_shares jsonb not null default '{}'
    constraint provider_apps_quota_shares_check check (jsonb_typeof(quota_shares) = 'object'),
  created_at timestamptz not null default app.now(),
  updated_at timestamptz not null default app.now(),
  constraint provider_apps_provider_key unique (provider, host),
  constraint provider_apps_credential_check
    check (num_nulls(ciphertext, wrapped_key, master_key_id, set_at) in (0, 4)),
  constraint provider_apps_previous_check check (
    num_nulls(previous_ciphertext, previous_wrapped_key, previous_master_key_id, previous_until) in (0, 4))
);
create index provider_apps_set_by_idx on provider_apps (set_by);
create index provider_apps_switched_by_idx on provider_apps (switched_by);
create index provider_apps_previous_due_idx on provider_apps (previous_until) where previous_until is not null;
comment on table provider_apps is 'The platform''s own app credentials at one provider';
select app.shape_secret('provider_apps', holder => 'platform');

-- ---------------------------------------------------------------------------------------------------
-- provider_keys: the key of one model provider. 24 section 8, 18b section 5.8.
-- Changed every 90 days. The program checks a new key live before it is stored, and the old one is then
-- removed at the provider. Whether the provider is on is a field of ai_providers.
-- ---------------------------------------------------------------------------------------------------
create table provider_keys (
  -- Bound into the encryption, so it is always given. A change of the key brings a new id.
  id uuid primary key,
  -- The provider's name in the registry of adapters, such as anthropic.
  provider text not null unique
    constraint provider_keys_provider_check check (provider ~ '^[a-z][a-z0-9_]*$'),
  ciphertext bytea not null constraint provider_keys_ciphertext_check check (octet_length(ciphertext) > 0),
  wrapped_key bytea not null constraint provider_keys_wrapped_key_check check (octet_length(wrapped_key) > 0),
  master_key_id text not null constraint provider_keys_master_key_id_check check (master_key_id <> ''),
  set_at timestamptz not null default app.now(),
  set_by uuid references identities (id),
  last_used_at timestamptz,
  created_at timestamptz not null default app.now(),
  updated_at timestamptz not null default app.now()
);
create index provider_keys_set_by_idx on provider_keys (set_by);
comment on table provider_keys is 'One model provider''s key';
select app.shape_secret('provider_keys', holder => 'platform');

-- ---------------------------------------------------------------------------------------------------
-- What has to look past a policy.
-- ---------------------------------------------------------------------------------------------------

-- A provider's webhook, or a mail push: which connections its own id belongs to. Two organizations may have
-- connected the same thing.
create function app.connections_by_external(wanted_provider text, wanted_external_id text)
returns table (org_id uuid, connection_id uuid, state text)
language sql stable security definer set search_path = pg_catalog, public, app, pg_temp as $$
  select c.org_id, c.id, c.state from connections c
  where c.provider = wanted_provider and c.external_id = wanted_external_id
    and c.state not in ('connecting', 'removed')
$$;
select app.expose('app.connections_by_external(text, text)', 'superseo_api');

-- A machine that enrols holds only the one-time code.
create function app.runner_by_enroll_code(wanted_hash bytea)
returns table (org_id uuid, runner_id uuid, enroll_expires_at timestamptz)
language sql stable security definer set search_path = pg_catalog, public, app, pg_temp as $$
  select r.org_id, r.id, r.enroll_expires_at from runners r
  where r.enroll_code_hash = wanted_hash and r.state = 'enrolling'
$$;
select app.expose('app.runner_by_enroll_code(bytea)', 'superseo_api');

-- A runner that dials in names its key. A revoked one is found too, so that the refusal can be recorded.
create function app.runner_by_key(wanted_key bytea)
returns table (org_id uuid, runner_id uuid, state text)
language sql stable security definer set search_path = pg_catalog, public, app, pg_temp as $$
  select r.org_id, r.id, r.state from runners r where r.public_key = wanted_key
$$;
select app.expose('app.runner_by_key(bytea)', 'superseo_api');

-- How many sessions the cloud broker has now, of all organizations. It holds a lock to the end of the
-- transaction, so two sessions that start at the same moment cannot both take the last slot.
create function app.lock_cloud_slots() returns integer
language plpgsql security definer set search_path = pg_catalog, public, app, pg_temp as $$
begin
  perform pg_advisory_xact_lock(hashtext('app.lock_cloud_slots'));
  return (select count(*) from browser_sessions
    where place = 'cloud' and state in ('starting', 'running', 'handoff', 'closing'));
end
$$;
select app.expose('app.lock_cloud_slots()', 'superseo_api');

-- connector.list and connector.get: everything about the platform's apps except a credential.
create function app.provider_app_facts()
returns table (
  id uuid, provider text, host text, name text, has_credential boolean, set_at timestamptz, set_by uuid,
  previous_until timestamptz, is_enabled boolean, switched_at timestamptz, switched_by uuid, switched_reason text,
  health text, health_detail text, last_checked_at timestamptz, last_check_ms integer, recent_checks jsonb,
  quota_use jsonb, quota_read_at timestamptz, quota_shares jsonb
)
language sql stable security definer set search_path = pg_catalog, public, app, pg_temp as $$
  select a.id, a.provider, a.host, a.name, a.ciphertext is not null, a.set_at, a.set_by,
    a.previous_until, a.is_enabled, a.switched_at, a.switched_by, a.switched_reason,
    a.health, a.health_detail, a.last_checked_at, a.last_check_ms, a.recent_checks,
    a.quota_use, a.quota_read_at, a.quota_shares
  from provider_apps a where app.is_admin_app()
  order by a.provider, a.host
$$;
select app.expose('app.provider_app_facts()', 'superseo_admin');

-- connector.key_set. The credential before it keeps working for 24 hours.
create function app.set_provider_app_credential(
  app_id uuid, new_ciphertext bytea, new_wrapped_key bytea, new_master_key_id text
) returns boolean
language sql security definer set search_path = pg_catalog, public, app, pg_temp as $$
  with changed as (
    update provider_apps a set
      previous_ciphertext = a.ciphertext,
      previous_wrapped_key = a.wrapped_key,
      previous_master_key_id = a.master_key_id,
      previous_until = case when a.ciphertext is not null then app.now() + interval '24 hours' end,
      ciphertext = new_ciphertext,
      wrapped_key = new_wrapped_key,
      master_key_id = new_master_key_id,
      set_at = app.now(),
      set_by = app.identity_id()
    where a.id = app_id and app.is_admin_app()
    returning 1
  )
  select exists (select from changed)
$$;
select app.expose('app.set_provider_app_credential(uuid, bytea, bytea, text)', 'superseo_admin');

-- connector.disable and connector.enable.
create function app.switch_provider_app(app_id uuid, turn_on boolean, why text) returns boolean
language sql security definer set search_path = pg_catalog, public, app, pg_temp as $$
  with changed as (
    update provider_apps a set
      is_enabled = turn_on, switched_at = app.now(), switched_by = app.identity_id(), switched_reason = why
    where a.id = app_id and app.is_admin_app()
    returning 1
  )
  select exists (select from changed)
$$;
select app.expose('app.switch_provider_app(uuid, boolean, text)', 'superseo_admin');

-- connector.quota_set.
create function app.share_provider_app_quota(app_id uuid, shares jsonb) returns boolean
language sql security definer set search_path = pg_catalog, public, app, pg_temp as $$
  with changed as (
    update provider_apps a set quota_shares = shares where a.id = app_id and app.is_admin_app() returning 1
  )
  select exists (select from changed)
$$;
select app.expose('app.share_provider_app_quota(uuid, jsonb)', 'superseo_admin');

-- A person connects an account on a server where the platform has no app yet, as on a Mastodon instance: the
-- connector registers one there. A server that is known keeps the app it has. False: it was known.
create function app.add_provider_app_host(
  new_id uuid, for_provider text, at_host text, app_name text,
  new_ciphertext bytea, new_wrapped_key bytea, new_master_key_id text
) returns boolean
language sql security definer set search_path = pg_catalog, public, app, pg_temp as $$
  with added as (
    insert into provider_apps (id, provider, host, name, ciphertext, wrapped_key, master_key_id, set_at)
    select new_id, for_provider, at_host, app_name, new_ciphertext, new_wrapped_key, new_master_key_id, app.now()
    where at_host <> ''
    on conflict (provider, host) do nothing
    returning 1
  )
  select exists (select from added)
$$;
select app.expose('app.add_provider_app_host(uuid, text, text, text, bytea, bytea, text)', 'superseo_api');

-- connector.check, and the check on a schedule: both run in the worker.
create function app.record_provider_app_check(
  app_id uuid, found_health text, found_detail text, took_ms integer, checks jsonb
) returns void
language sql security definer set search_path = pg_catalog, public, app, pg_temp as $$
  update provider_apps a set
    health = found_health, health_detail = found_detail, last_check_ms = took_ms, last_checked_at = app.now(),
    recent_checks = checks
  where a.id = app_id
$$;
select app.expose('app.record_provider_app_check(uuid, text, text, integer, jsonb)', 'superseo_api');

create function app.record_provider_app_quota(app_id uuid, found_use jsonb) returns void
language sql security definer set search_path = pg_catalog, public, app, pg_temp as $$
  update provider_apps a set quota_use = found_use, quota_read_at = app.now() where a.id = app_id
$$;
select app.expose('app.record_provider_app_quota(uuid, jsonb)', 'superseo_api');

-- The credential of before a change, once its 24 hours have passed.
create function app.drop_previous_provider_app_credentials(at timestamptz) returns integer
language sql security definer set search_path = pg_catalog, public, app, pg_temp as $$
  with dropped as (
    update provider_apps set previous_ciphertext = null, previous_wrapped_key = null,
      previous_master_key_id = null, previous_until = null
    where previous_until <= at
    returning 1
  )
  select count(*)::integer from dropped
$$;
select app.expose('app.drop_previous_provider_app_credentials(timestamptz)', 'superseo_system');

-- provider.list and provider.get: which model providers have a key, and how old it is.
create function app.provider_key_facts()
returns table (provider text, set_at timestamptz, set_by uuid, last_used_at timestamptz)
language sql stable security definer set search_path = pg_catalog, public, app, pg_temp as $$
  select k.provider, k.set_at, k.set_by, k.last_used_at from provider_keys k
  where app.is_admin_app() order by k.provider
$$;
select app.expose('app.provider_key_facts()', 'superseo_admin');

-- provider.key_set.
create function app.set_provider_key(
  new_id uuid, for_provider text, new_ciphertext bytea, new_wrapped_key bytea, new_master_key_id text
) returns boolean
language sql security definer set search_path = pg_catalog, public, app, pg_temp as $$
  with stored as (
    insert into provider_keys as k (id, provider, ciphertext, wrapped_key, master_key_id, set_at, set_by)
    select new_id, for_provider, new_ciphertext, new_wrapped_key, new_master_key_id, app.now(), app.identity_id()
    where app.is_admin_app()
    on conflict (provider) do update set
      id = excluded.id, ciphertext = excluded.ciphertext, wrapped_key = excluded.wrapped_key,
      master_key_id = excluded.master_key_id, set_at = excluded.set_at, set_by = excluded.set_by,
      last_used_at = null
    returning 1
  )
  select exists (select from stored)
$$;
select app.expose('app.set_provider_key(uuid, text, bytea, bytea, text)', 'superseo_admin');

create function app.mark_provider_key_used(used_provider text) returns void
language sql security definer set search_path = pg_catalog, public, app, pg_temp as $$
  update provider_keys k set last_used_at = app.now() where k.provider = used_provider
$$;
select app.expose('app.mark_provider_key_used(text)', 'superseo_api');

-- The yearly change of the master key, for the platform's own secrets: the data key of a row is wrapped
-- again and no secret is encrypted again. It matches the wrapping it replaces, so a credential that was
-- changed meanwhile is left alone. False: nothing matched.
create function app.rewrap_platform_key(old_wrapped_key bytea, new_wrapped_key bytea, new_master_key_id text)
returns boolean
language sql security definer set search_path = pg_catalog, public, app, pg_temp as $$
  with current_apps as (
    update provider_apps set
      wrapped_key = case when wrapped_key = old_wrapped_key then new_wrapped_key else wrapped_key end,
      master_key_id = case when wrapped_key = old_wrapped_key then new_master_key_id else master_key_id end,
      previous_wrapped_key = case when previous_wrapped_key = old_wrapped_key then new_wrapped_key
        else previous_wrapped_key end,
      previous_master_key_id = case when previous_wrapped_key = old_wrapped_key then new_master_key_id
        else previous_master_key_id end
    where wrapped_key = old_wrapped_key or previous_wrapped_key = old_wrapped_key
    returning 1
  ), keys as (
    update provider_keys set wrapped_key = new_wrapped_key, master_key_id = new_master_key_id
    where wrapped_key = old_wrapped_key
    returning 1
  )
  select exists (select from current_apps) or exists (select from keys)
$$;
select app.expose('app.rewrap_platform_key(bytea, bytea, text)', 'superseo_api');
