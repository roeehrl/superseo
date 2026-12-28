-- MCP, sessions and events: chapter 27 section 17. Operations of the platform: chapter 27 section 18.
--
-- Two tables here are not in the list of chapter 27, because an operation or a rule cannot be kept without
-- them: event_counters (01 section 8, a rising number per organization that outlives the 14 days an event
-- is kept) and customer_notes (20 section 4, customer.note_add).
--
-- A table with "hidden" platform rows also keeps the rows of the admin server, or of a change of the
-- platform itself. Those rows name no organization. In a log, only org_id is a foreign key: the other ids
-- stay as they were written, also after the thing they name is gone.
-- A person of the platform's own team has no membership, so a platform table names the identity.

-- ---------------------------------------------------------------------------------------------------
-- sessions: one sign-in of one person in one app. 24 section 4. The row is deleted when it ends.
-- ---------------------------------------------------------------------------------------------------
create table sessions (
  id uuid primary key default gen_random_uuid(),
  identity_id uuid not null references identities (id) on delete cascade,
  app text not null constraint sessions_app_check check (app in ('app', 'admin')),
  -- The hash of the id that the cookie, or the phone's secure store, holds.
  id_hash bytea not null unique,
  kind text not null default 'browser' constraint sessions_kind_check check (kind in ('browser', 'phone')),
  signed_in_with text not null
    constraint sessions_signed_in_with_check check (signed_in_with in ('google', 'email_link')),
  -- The device as the person reads it on Settings, such as "Safari on a Mac".
  device_name text not null default '',
  -- The registered phone or browser, where there is one.
  device_id uuid references devices (id) on delete set null,
  -- The organization the person looks at. The membership is read again on every request.
  current_org_id uuid references organizations (id) on delete set null,
  -- The last fresh sign-in. Some acts need one of the last 10 minutes.
  signed_in_at timestamptz not null default app.now(),
  last_used_at timestamptz not null default app.now(),
  -- 30 days in the main app and 12 hours in the admin app, however much it is used. The limit for a session
  -- that is not used, 14 days and 1 hour, counts from last_used_at.
  expires_at timestamptz not null,
  created_at timestamptz not null default app.now(),
  updated_at timestamptz not null default app.now(),
  constraint sessions_phone_check check (kind = 'browser' or app = 'app')
);
create index sessions_identity_idx on sessions (identity_id, last_used_at desc);
create index sessions_device_idx on sessions (device_id) where device_id is not null;
create index sessions_current_org_idx on sessions (current_org_id) where current_org_id is not null;
create index sessions_due_idx on sessions (expires_at);
comment on table sessions is 'One sign-in of one person in one app';
select app.shape_person('sessions');

-- ---------------------------------------------------------------------------------------------------
-- support_sessions: one "View as" session. 24 section 12, 18b section 5.4.
-- It is not a row of sessions. Each one also writes to the customer's access_log.
-- ---------------------------------------------------------------------------------------------------
create table support_sessions (
  id uuid primary key default gen_random_uuid(),
  -- The platform owner who looks.
  identity_id uuid not null references identities (id),
  -- The name stays when the organization was deleted.
  org_id uuid references organizations (id) on delete set null,
  org_name text not null,
  -- The role it reads as, and the member whose view was chosen, where one was.
  reads_as_role text not null
    constraint support_sessions_reads_as_role_check check (reads_as_role in ('owner', 'admin', 'member', 'viewer')),
  reads_as_membership_id uuid,
  reason text not null constraint support_sessions_reason_check check (btrim(reason) <> ''),
  started_at timestamptz not null default app.now(),
  ends_at timestamptz not null,
  -- Set when writing was turned on, with its own reason.
  write_enabled_at timestamptz,
  write_reason text,
  ended_at timestamptz,
  ended_by uuid references identities (id),
  how_ended text constraint support_sessions_how_ended_check check (how_ended in ('by_hand', 'ran_out')),
  created_at timestamptz not null default app.now(),
  updated_at timestamptz not null default app.now(),
  constraint support_sessions_reads_as_fkey foreign key (org_id, reads_as_membership_id)
    references memberships (org_id, id) on delete set null (reads_as_membership_id),
  constraint support_sessions_ends_check check (ends_at > started_at and ends_at <= started_at + interval '30 minutes'),
  constraint support_sessions_write_check
    check ((write_enabled_at is null) = (write_reason is null) and btrim(write_reason) <> ''),
  constraint support_sessions_ended_check check ((ended_at is null) = (how_ended is null))
);
create unique index support_sessions_one_open_idx on support_sessions (identity_id) where ended_at is null;
create index support_sessions_org_idx on support_sessions (org_id, started_at desc);
create index support_sessions_newest_idx on support_sessions (started_at desc);
create index support_sessions_due_idx on support_sessions (ends_at) where ended_at is null;
comment on table support_sessions is 'One "View as" session of the platform owner in one organization';
select app.shape_platform('support_sessions');

-- ---------------------------------------------------------------------------------------------------
-- mcp_clients: one registered MCP client of one server. 24 section 5. Each API's sign-in flow writes its own.
-- ---------------------------------------------------------------------------------------------------
create table mcp_clients (
  id uuid primary key default gen_random_uuid(),
  server text not null constraint mcp_clients_server_check check (server in ('main', 'admin')),
  -- The client's id in the protocol: the address of its metadata document, or an id this server gave it.
  client_id text not null,
  registered_by text not null
    constraint mcp_clients_registered_by_check check (registered_by in ('metadata_document', 'dynamic')),
  name text not null default '',
  -- Matched exactly, with any port allowed on the local machine.
  redirect_uris text[] not null constraint mcp_clients_redirect_uris_check check (cardinality(redirect_uris) > 0),
  -- A client that registered itself is shown as not verified.
  is_verified boolean not null default false,
  -- The registration as the client gave it, and when its document was read last.
  metadata jsonb not null default '{}'
    constraint mcp_clients_metadata_check check (jsonb_typeof(metadata) = 'object'),
  metadata_read_at timestamptz,
  created_at timestamptz not null default app.now(),
  updated_at timestamptz not null default app.now(),
  constraint mcp_clients_client_id_key unique (server, client_id),
  -- What a login points at, so that a login of one server cannot use a client of the other.
  constraint mcp_clients_server_key unique (server, id)
);
create index mcp_clients_age_idx on mcp_clients (created_at);
comment on table mcp_clients is 'One registered MCP client of one server';
select app.shape_platform('mcp_clients', api_write => true);

-- ---------------------------------------------------------------------------------------------------
-- mcp_logins: one approved login of one person's agent, bound to one server and one organization.
-- 24 section 5, 21 section 17.
-- A client asks before anyone has signed in, so a request has no person and no organization until a person
-- takes it on the approval page. A login of the admin server never has an organization.
-- ---------------------------------------------------------------------------------------------------
create table mcp_logins (
  id uuid primary key default gen_random_uuid(),
  org_id uuid references organizations (id) on delete cascade,
  identity_id uuid references identities (id),
  server text not null constraint mcp_logins_server_check check (server in ('main', 'admin')),
  client_id uuid not null,
  -- What the client asked for, and what the person gave.
  requested_level text
    constraint mcp_logins_requested_level_check check (requested_level in ('read_only', 'operate', 'administer')),
  level text constraint mcp_logins_level_check check (level in ('read_only', 'operate', 'administer')),
  state text not null default 'pending'
    constraint mcp_logins_state_check check (state in ('pending', 'active', 'expired', 'ended', 'refused')),
  asked_at timestamptz not null default app.now(),
  -- When this state runs out: 10 minutes for a request, 30 days from the last renewal, or 8 hours.
  expires_at timestamptz not null,

  -- The authorization request: where the client returns to, the server it named, its own state value, and
  -- the PKCE challenge, which is always S256.
  redirect_uri text not null,
  resource text not null,
  client_state text,
  code_challenge text not null,
  -- The code is good for 60 seconds and once. It is kept after its use, so that a second use is seen.
  code_hash bytea unique,
  code_expires_at timestamptz,
  code_used_at timestamptz,

  approved_at timestamptz,
  -- The id of the session stays after the session is gone.
  approved_session_id uuid,
  renewed_at timestamptz,
  last_used_at timestamptz,
  ended_at timestamptz,
  -- The person who ended it. Empty when the platform did.
  ended_by uuid references identities (id),
  ended_reason text
    constraint mcp_logins_ended_reason_check
    check (ended_reason in ('by_person', 'by_admin', 'token_reuse', 'code_reuse', 'access_removed')),
  created_at timestamptz not null default app.now(),
  updated_at timestamptz not null default app.now(),
  constraint mcp_logins_org_id_key unique (org_id, id),
  constraint mcp_logins_client_fkey foreign key (server, client_id) references mcp_clients (server, id),
  constraint mcp_logins_membership_fkey foreign key (org_id, identity_id)
    references memberships (org_id, identity_id),
  constraint mcp_logins_org_check check (
    case when server = 'admin' then org_id is null
      else org_id is not null or state in ('pending', 'refused') end
  ),
  constraint mcp_logins_given_check check (
    state in ('pending', 'refused')
    or (identity_id is not null and level is not null and approved_at is not null)
  ),
  -- The admin server has no Operate.
  constraint mcp_logins_admin_level_check check (server = 'main' or level is distinct from 'operate'),
  constraint mcp_logins_code_check check ((code_hash is null) = (code_expires_at is null)),
  constraint mcp_logins_ended_check check ((state = 'ended') = (ended_at is not null and ended_reason is not null))
);
create index mcp_logins_org_idx on mcp_logins (org_id, state, last_used_at desc);
create index mcp_logins_person_idx on mcp_logins (org_id, identity_id);
create index mcp_logins_identity_idx on mcp_logins (identity_id);
create index mcp_logins_client_idx on mcp_logins (client_id);
create index mcp_logins_due_idx on mcp_logins (expires_at) where state in ('pending', 'active');
comment on table mcp_logins is 'One login of one person''s agent, bound to one server and one organization';
select app.shape_org('mcp_logins', admin_read => 'all', admin_write => 'named', platform_rows => 'hidden');

-- ---------------------------------------------------------------------------------------------------
-- api_tokens: the hash of one token: a login's access or refresh token, or a script's. 24 section 5.
-- ---------------------------------------------------------------------------------------------------
create table api_tokens (
  id uuid primary key default gen_random_uuid(),
  org_id uuid references organizations (id) on delete cascade,
  identity_id uuid not null references identities (id),
  kind text not null constraint api_tokens_kind_check check (kind in ('access', 'refresh', 'script')),
  -- Empty for a script's token, which belongs to no login.
  login_id uuid references mcp_logins (id) on delete cascade,
  token_hash bytea not null unique,
  -- A token is accepted only by the server it was issued for.
  server text not null constraint api_tokens_server_check check (server in ('main', 'admin')),
  level text not null constraint api_tokens_level_check check (level in ('read_only', 'operate', 'administer')),
  -- The name a person gave a script's token.
  label text,
  state text not null default 'active'
    constraint api_tokens_state_check check (state in ('active', 'expired', 'revoked')),
  expires_at timestamptz not null,
  last_used_at timestamptz,
  -- When a refresh token was exchanged. Coming back after that ends the login.
  exchanged_at timestamptz,
  revoked_at timestamptz,
  revoked_by uuid references identities (id),
  created_at timestamptz not null default app.now(),
  updated_at timestamptz not null default app.now(),
  constraint api_tokens_org_id_key unique (org_id, id),
  constraint api_tokens_login_fkey foreign key (org_id, login_id) references mcp_logins (org_id, id) on delete cascade,
  constraint api_tokens_membership_fkey foreign key (org_id, identity_id)
    references memberships (org_id, identity_id),
  constraint api_tokens_org_check check ((server = 'main') = (org_id is not null)),
  constraint api_tokens_admin_level_check check (server = 'main' or level <> 'operate'),
  constraint api_tokens_script_check check (
    (kind = 'script') = (login_id is null) and (kind = 'script') = (label is not null)
  ),
  constraint api_tokens_script_expiry_check
    check (kind <> 'script' or expires_at <= created_at + interval '90 days'),
  constraint api_tokens_exchanged_check check (exchanged_at is null or kind = 'refresh'),
  constraint api_tokens_revoked_check check ((state = 'revoked') = (revoked_at is not null))
);
create index api_tokens_person_idx on api_tokens (org_id, identity_id, kind);
create index api_tokens_identity_idx on api_tokens (identity_id);
create index api_tokens_login_idx on api_tokens (login_id) where login_id is not null;
create index api_tokens_due_idx on api_tokens (expires_at) where state = 'active';
comment on table api_tokens is 'The hash of one token: of a login, or made for a script';
select app.shape_org('api_tokens', admin_write => 'named', platform_rows => 'hidden');

-- ---------------------------------------------------------------------------------------------------
-- mcp_calls: one call through a connector, refused ones included. No bodies. 24 sections 5 and 13.
-- ---------------------------------------------------------------------------------------------------
create table mcp_calls (
  id uuid not null default gen_random_uuid(),
  at timestamptz not null default app.now(),
  -- Empty on the admin server, and for a call whose token named nobody.
  org_id uuid references organizations (id) on delete cascade,
  server text not null constraint mcp_calls_server_check check (server in ('main', 'admin')),
  identity_id uuid,
  login_id uuid,
  -- The script's token, where there is no login.
  token_id uuid,
  client_id uuid,
  client_name text not null default '',
  level text constraint mcp_calls_level_check check (level in ('read_only', 'operate', 'administer')),
  tool text not null,
  -- Empty for a tool that calls no operation, or that was refused before one was known.
  operation text,
  effect text constraint mcp_calls_effect_check check (effect in ('READ', 'WRITE', 'DANGER')),
  -- The status of the answer (20 section 2), or failed when there was none.
  outcome text not null
    constraint mcp_calls_outcome_check
    check (outcome in ('ok', 'released', 'pending_approval', 'needs_confirm', 'refused', 'failed')),
  refusal_reason text
    constraint mcp_calls_refusal_reason_check
    check (refusal_reason in ('level', 'role', 'never', 'not_found', 'invalid', 'state', 'guardrail', 'limit',
      'budget', 'switch', 'scope', 'expired')),
  -- The level or the role that was missing.
  needed text,
  duration_ms integer not null constraint mcp_calls_duration_ms_check check (duration_ms >= 0),
  created_at timestamptz not null default app.now(),
  primary key (id, at),
  constraint mcp_calls_refused_check check ((outcome = 'refused') = (refusal_reason is not null))
) partition by range (at);
create index mcp_calls_newest_idx on mcp_calls (org_id, at desc);
create index mcp_calls_login_idx on mcp_calls (login_id, at desc);
create index mcp_calls_person_idx on mcp_calls (org_id, identity_id, at desc);
comment on table mcp_calls is 'One call through a connector, refused ones included, without its body';
select app.shape_log('mcp_calls', admin_read => 'all', admin_write => 'named', platform_rows => 'hidden');
select app.mark_monthly('mcp_calls');

-- ---------------------------------------------------------------------------------------------------
-- event_counters: the number of the newest event of one organization, and in one row of the platform.
-- 01 section 8. An event is deleted after 14 days and its number is never given again, so the newest number
-- cannot be read from the events. Only the trigger of events writes it.
-- ---------------------------------------------------------------------------------------------------
create table event_counters (
  id uuid primary key default gen_random_uuid(),
  org_id uuid references organizations (id) on delete cascade,
  last_number bigint not null constraint event_counters_last_number_check check (last_number > 0),
  created_at timestamptz not null default app.now(),
  updated_at timestamptz not null default app.now(),
  constraint event_counters_org_key unique nulls not distinct (org_id)
);
comment on table event_counters is 'The number of the newest event of one organization, or of the platform';
select app.shape_org('event_counters', platform_rows => 'hidden', api_write => false);

-- ---------------------------------------------------------------------------------------------------
-- events: one change, numbered per organization. 01 section 8, 21 section 1. A change of a platform record
-- is written once for the platform, with no organization, and once in each organization it touches
-- (21 section 25.1).
-- ---------------------------------------------------------------------------------------------------
create table events (
  id uuid not null default gen_random_uuid(),
  at timestamptz not null default app.now(),
  org_id uuid references organizations (id) on delete cascade,
  -- Given by the trigger below, whatever the writer says.
  number bigint not null default 0 constraint events_number_check check (number > 0),
  -- record.what_happened, such as approval.approved.
  name text not null constraint events_name_check check (name ~ '^[a-z][a-z_]*\.[a-z][a-z_]*$'),
  record_kind text not null,
  record_id uuid not null,
  product_id uuid,
  -- Empty where the record has no state, or was just made.
  state_before text,
  state_after text,
  -- Who caused it.
  caller_kind text not null
    constraint events_caller_kind_check
    check (caller_kind in ('person', 'person_agent', 'platform_agent', 'job', 'support')),
  identity_id uuid,
  membership_id uuid,
  login_id uuid,
  agent_type text,
  run_id uuid,
  job_kind text,
  operation text,
  -- What else the event carries: ids, names, dates and counts. Never content and never a secret.
  params jsonb not null default '{}' constraint events_params_check check (jsonb_typeof(params) = 'object'),
  -- When the dispatcher handed it on.
  published_at timestamptz,
  created_at timestamptz not null default app.now(),
  primary key (id, at),
  constraint events_number_key unique nulls not distinct (org_id, number, at)
) partition by range (at);
create index events_record_idx on events (org_id, record_kind, record_id, number);
create index events_name_idx on events (org_id, name, number);
create index events_unpublished_idx on events (at) where published_at is null;
comment on table events is 'One change, numbered per organization: record.what_happened';
select app.shape_org('events', admin_write => 'named', platform_rows => 'hidden');
select app.mark_monthly('events', kept_days => 14);

-- The counter's row stays locked until the writer commits. So the events of one organization become visible
-- in the order of their numbers, and a reader that goes on from its cursor misses none.
create function app.number_event() returns trigger
language plpgsql security definer set search_path = pg_catalog, public, app, pg_temp as $$
begin
  insert into event_counters as c (org_id, last_number) values (new.org_id, 1)
  on conflict (org_id) do update set last_number = c.last_number + 1
  returning c.last_number into new.number;
  return new;
end
$$;
create trigger number_event before insert on events for each row execute function app.number_event();

-- ---------------------------------------------------------------------------------------------------
-- audit_log: one change, or one refusal. 24 section 13. Ids and names, never content.
-- A change of the platform itself has no organization, and names the one it is about.
-- ---------------------------------------------------------------------------------------------------
create table audit_log (
  id uuid not null default gen_random_uuid(),
  at timestamptz not null default app.now(),
  org_id uuid references organizations (id) on delete cascade,
  about_org_id uuid,
  operation text not null,
  effect text constraint audit_log_effect_check check (effect in ('READ', 'WRITE', 'DANGER')),
  record_kind text,
  record_id uuid,
  record_name text not null default '',
  product_id uuid,

  -- Both identities where there are two: the person, and the agent, the job or the support session.
  caller_kind text not null
    constraint audit_log_caller_kind_check
    check (caller_kind in ('person', 'person_agent', 'platform_agent', 'job', 'support')),
  channel text
    constraint audit_log_channel_check check (channel in ('app', 'phone', 'approval_page', 'connector', 'ops')),
  identity_id uuid,
  membership_id uuid,
  person_name text not null default '',
  login_id uuid,
  token_id uuid,
  client_name text not null default '',
  agent_type text,
  run_id uuid,
  job_kind text,
  support_session_id uuid,

  outcome text not null
    constraint audit_log_outcome_check
    check (outcome in ('ok', 'released', 'pending_approval', 'needs_confirm', 'refused', 'failed')),
  refusal_reason text
    constraint audit_log_refusal_reason_check
    check (refusal_reason in ('level', 'role', 'never', 'not_found', 'invalid', 'state', 'guardrail', 'limit',
      'budget', 'switch', 'scope', 'expired')),
  -- The level or the role that was missing.
  needed text,
  -- The reason a person typed, where the operation asks for one.
  reason text,
  -- What the act needs besides: the value of a switch before and after, the standing approval and who gave
  -- it, the trip, the default_action and its answer_by. Ids, names, dates and counts.
  details jsonb not null default '{}' constraint audit_log_details_check check (jsonb_typeof(details) = 'object'),
  created_at timestamptz not null default app.now(),
  primary key (id, at),
  constraint audit_log_about_org_check check (org_id is null or about_org_id is null),
  constraint audit_log_refused_check check ((outcome = 'refused') = (refusal_reason is not null))
) partition by range (at);
create index audit_log_newest_idx on audit_log (org_id, at desc);
create index audit_log_about_org_idx on audit_log (about_org_id, at desc) where about_org_id is not null;
create index audit_log_record_idx on audit_log (org_id, record_kind, record_id, at desc);
create index audit_log_operation_idx on audit_log (org_id, operation, at desc);
create index audit_log_person_idx on audit_log (org_id, identity_id, at desc);
comment on table audit_log is 'One change or refusal: the operation, the record, who, the outcome and the time';
select app.shape_log('audit_log', admin_read => 'all', admin_write => 'named', platform_rows => 'hidden');
select app.mark_monthly('audit_log');

-- ---------------------------------------------------------------------------------------------------
-- access_log: one read that deserves a record. 24 section 13, 28 section 5. The customer reads it.
-- ---------------------------------------------------------------------------------------------------
create table access_log (
  id uuid not null default gen_random_uuid(),
  at timestamptz not null default app.now(),
  org_id uuid not null references organizations (id) on delete cascade,
  kind text not null
    constraint access_log_kind_check
    check (kind in ('repository_file', 'mail_thread', 'recording', 'support_session', 'admin_operation',
      'sign_in_code')),
  operation text,
  record_kind text,
  record_id uuid,
  -- What was read, in one name: the path of the file, the sender of the code. Never the content, the code or
  -- the message.
  subject text not null default '',
  -- For a sign-in code: the account and its site.
  account_id uuid,
  site text,

  caller_kind text not null
    constraint access_log_caller_kind_check
    check (caller_kind in ('person', 'person_agent', 'platform_agent', 'job', 'support')),
  identity_id uuid,
  membership_id uuid,
  person_name text not null default '',
  login_id uuid,
  client_name text not null default '',
  agent_type text,
  run_id uuid,
  job_kind text,

  -- For a support session: which one, its step, and the reason as it was typed. Its end is a row of its own,
  -- with how long it lasted.
  support_session_id uuid,
  support_step text
    constraint access_log_support_step_check
    check (support_step in ('started', 'screen_opened', 'writing_enabled', 'ended')),
  reason text,
  duration_seconds integer constraint access_log_duration_seconds_check check (duration_seconds >= 0),
  created_at timestamptz not null default app.now(),
  primary key (id, at),
  constraint access_log_support_check check (
    (kind = 'support_session') = (support_step is not null)
    and (kind <> 'support_session' or support_session_id is not null)
  )
) partition by range (at);
create index access_log_newest_idx on access_log (org_id, at desc);
create index access_log_kind_idx on access_log (org_id, kind, at desc);
create index access_log_record_idx on access_log (org_id, record_kind, record_id, at desc);
create index access_log_support_idx on access_log (support_session_id, at) where support_session_id is not null;
comment on table access_log is 'One read that deserves a record: who read what, and when';
select app.shape_log('access_log', admin_write => 'named');
select app.mark_monthly('access_log');

-- ---------------------------------------------------------------------------------------------------
-- security_events: one security event. 24 section 13, 25 section 9. Ids only, never content.
-- The first five kinds are those of chapter 27. The others are the ones chapter 25 section 9 watches. A
-- standing approval whose fingerprint did not match is approval_hash_mismatch on a standing_approval.
-- ---------------------------------------------------------------------------------------------------
create table security_events (
  id uuid not null default gen_random_uuid(),
  at timestamptz not null default app.now(),
  org_id uuid references organizations (id) on delete cascade,
  kind text not null
    constraint security_events_kind_check
    check (kind in ('refresh_token_reuse', 'approval_hash_mismatch', 'policy_refusal', 'runner_pass_refused',
      'possible_injection', 'standing_release_invalid', 'failed_sign_ins', 'runner_new_address',
      'admin_name_public', 'secret_in_log')),
  record_kind text,
  record_id uuid,
  identity_id uuid,
  login_id uuid,
  run_id uuid,
  created_at timestamptz not null default app.now(),
  primary key (id, at),
  constraint security_events_record_check check ((record_kind is null) = (record_id is null))
) partition by range (at);
create index security_events_org_idx on security_events (org_id, at desc);
create index security_events_kind_idx on security_events (kind, at desc);
comment on table security_events is 'One security event, by ids only';
select app.shape_log('security_events', admin_read => 'all', admin_write => 'named', platform_rows => 'hidden');
select app.mark_monthly('security_events');

-- ---------------------------------------------------------------------------------------------------
-- idempotency_keys: one write that was answered. 01 section 9. Written in the transaction of the write.
-- An answer may repeat what is behind a wall, so the admin app has no grant. The rows without an
-- organization are a write of the admin app, and org.create. They are reached through the two functions at
-- the end of this file. A secret that is shown once is taken out of the answer before it is stored.
-- ---------------------------------------------------------------------------------------------------
create table idempotency_keys (
  id uuid primary key default gen_random_uuid(),
  org_id uuid references organizations (id) on delete cascade,
  app text not null constraint idempotency_keys_app_check check (app in ('app', 'admin')),
  -- Who called: the kind of the caller and its id, such as login:<id>, person:<id> or run:<id>.
  caller text not null,
  key text not null constraint idempotency_keys_key_check check (key <> ''),
  operation text not null,
  body_hash bytea not null,
  answer jsonb not null,
  expires_at timestamptz not null default app.now() + interval '24 hours',
  created_at timestamptz not null default app.now(),
  constraint idempotency_keys_key_key unique nulls not distinct (org_id, app, caller, key)
);
create index idempotency_keys_due_idx on idempotency_keys (expires_at);
comment on table idempotency_keys is 'One write that was answered, so that a repeat gets the same answer';
select app.shape_org('idempotency_keys', admin_read => 'none', platform_rows => 'hidden');

-- ---------------------------------------------------------------------------------------------------
-- export_schedules: one export that repeats. 18b section 3.5. Each run is a row of files. Ending it
-- deletes the row.
-- ---------------------------------------------------------------------------------------------------
create table export_schedules (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations (id) on delete cascade,
  name text not null constraint export_schedules_name_check check (name <> ''),
  -- Which records it holds, over which window, as org.export_start takes them.
  holds jsonb not null constraint export_schedules_holds_check check (jsonb_typeof(holds) = 'object'),
  format text not null,
  every text not null constraint export_schedules_every_check check (every in ('day', 'week', 'month')),
  last_run_at timestamptz,
  next_run_at timestamptz not null,
  set_by uuid,
  set_via_login_id uuid,
  created_at timestamptz not null default app.now(),
  updated_at timestamptz not null default app.now(),
  constraint export_schedules_org_id_key unique (org_id, id),
  constraint export_schedules_set_by_fkey foreign key (org_id, set_by)
    references memberships (org_id, id) on delete set null (set_by)
);
create index export_schedules_due_idx on export_schedules (next_run_at);
comment on table export_schedules is 'One export that repeats';
select app.shape_org('export_schedules');

-- ---------------------------------------------------------------------------------------------------
-- files: one file a person can list or download. 24 section 2, 18b section 3.5.
-- An export of the platform's own audit log has no organization.
-- ---------------------------------------------------------------------------------------------------
create table files (
  id uuid primary key default gen_random_uuid(),
  org_id uuid references organizations (id) on delete cascade,
  product_id uuid,
  kind text not null constraint files_kind_check check (kind in ('export', 'upload', 'capture', 'trace')),
  state text not null default 'preparing'
    constraint files_state_check check (state in ('preparing', 'ready', 'failed', 'deleted')),
  name text not null constraint files_name_check check (name <> ''),
  -- What an export holds, as org.export_start took it.
  holds jsonb constraint files_holds_check check (jsonb_typeof(holds) = 'object'),
  -- Every key of an organization starts with its own prefix.
  r2_key text not null unique,
  content_type text not null,
  size_bytes bigint constraint files_size_bytes_check check (size_bytes >= 0),
  failed_reason text,
  -- Who made it: a member, a member's agent, a run, or a schedule. On a platform file, a person of the team.
  made_by uuid,
  made_via_login_id uuid,
  made_by_identity_id uuid references identities (id),
  run_id uuid,
  export_schedule_id uuid,
  ready_at timestamptz,
  -- An export: 7 days. Empty for a file that stays as long as an asset uses it.
  expires_at timestamptz,
  deleted_at timestamptz,
  created_at timestamptz not null default app.now(),
  updated_at timestamptz not null default app.now(),
  constraint files_org_id_key unique (org_id, id),
  constraint files_made_by_fkey foreign key (org_id, made_by)
    references memberships (org_id, id) on delete set null (made_by),
  constraint files_export_schedule_fkey foreign key (org_id, export_schedule_id)
    references export_schedules (org_id, id) on delete set null (export_schedule_id),
  constraint files_r2_key_check check (
    case when org_id is null then r2_key not like 'org/%' else starts_with(r2_key, 'org/' || org_id::text || '/') end
  ),
  constraint files_ready_check check (state <> 'ready' or (size_bytes is not null and ready_at is not null)),
  constraint files_failed_check check ((state = 'failed') = (failed_reason is not null)),
  constraint files_deleted_check check ((state = 'deleted') = (deleted_at is not null))
);
create index files_newest_idx on files (org_id, kind, created_at desc);
create index files_product_idx on files (org_id, product_id) where product_id is not null;
create index files_run_idx on files (org_id, run_id) where run_id is not null;
create index files_schedule_idx on files (org_id, export_schedule_id) where export_schedule_id is not null;
create index files_due_idx on files (expires_at) where expires_at is not null and state <> 'deleted';
comment on table files is 'One file a person can list or download: an export, an upload, a capture or a trace';
select app.shape_org('files', admin_write => 'named', platform_rows => 'hidden');

-- ---------------------------------------------------------------------------------------------------
-- webhooks: one outside address that the organization's events are sent to. 01 section 8, 21 section 25.
-- ---------------------------------------------------------------------------------------------------
create table webhooks (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations (id) on delete cascade,
  url text not null constraint webhooks_url_check check (url like 'https://%'),
  events text[] not null constraint webhooks_events_check check (cardinality(events) > 0),
  -- The row of connection_secrets that holds the signing secret.
  secret_id uuid,
  state text not null default 'active'
    constraint webhooks_state_check check (state in ('active', 'failing', 'paused')),
  last_ok_at timestamptz,
  -- The first failed try since a delivery last arrived.
  failing_since timestamptz,
  paused_at timestamptz,
  -- The number of the last event that arrived. What was missed is read with event.list from here.
  last_event_number bigint,
  -- Only events after this number are sent: the newest one when it was made, or when it was resumed.
  sends_after_number bigint not null default 0
    constraint webhooks_sends_after_number_check check (sends_after_number >= 0),
  resumed_at timestamptz,
  resumed_by uuid,
  resumed_via_login_id uuid,
  -- The person who is told when it pauses itself.
  made_by uuid,
  made_via_login_id uuid,
  created_at timestamptz not null default app.now(),
  updated_at timestamptz not null default app.now(),
  constraint webhooks_org_id_key unique (org_id, id),
  constraint webhooks_made_by_fkey foreign key (org_id, made_by)
    references memberships (org_id, id) on delete set null (made_by),
  constraint webhooks_resumed_by_fkey foreign key (org_id, resumed_by)
    references memberships (org_id, id) on delete set null (resumed_by),
  constraint webhooks_failing_check check ((state = 'active') = (failing_since is null)),
  constraint webhooks_paused_check check ((state = 'paused') = (paused_at is not null))
);
comment on table webhooks is 'One outside address that the organization''s events are sent to';
select app.shape_org('webhooks');

-- ---------------------------------------------------------------------------------------------------
-- webhook_deliveries: one try to deliver one event to one webhook. 01 section 8. No body.
-- The next try is a new row. A row that says retrying is due at next_try_at unless a later try is there.
-- ---------------------------------------------------------------------------------------------------
create table webhook_deliveries (
  id uuid not null default gen_random_uuid(),
  at timestamptz not null default app.now(),
  org_id uuid not null references organizations (id) on delete cascade,
  webhook_id uuid not null,
  -- Empty for the event that event.webhook_test makes up.
  event_number bigint,
  try integer not null constraint webhook_deliveries_try_check check (try between 1 and 12),
  -- Empty when the address did not answer within 10 seconds.
  response_code integer,
  duration_ms integer not null constraint webhook_deliveries_duration_ms_check check (duration_ms >= 0),
  state text not null
    constraint webhook_deliveries_state_check check (state in ('delivered', 'retrying', 'failed')),
  next_try_at timestamptz,
  created_at timestamptz not null default app.now(),
  primary key (id, at),
  constraint webhook_deliveries_once_key unique (org_id, webhook_id, event_number, try, at),
  constraint webhook_deliveries_webhook_fkey foreign key (org_id, webhook_id)
    references webhooks (org_id, id) on delete cascade,
  constraint webhook_deliveries_next_try_check check ((state = 'retrying') = (next_try_at is not null))
) partition by range (at);
create index webhook_deliveries_newest_idx on webhook_deliveries (org_id, webhook_id, at desc);
create index webhook_deliveries_due_idx on webhook_deliveries (org_id, next_try_at) where state = 'retrying';
comment on table webhook_deliveries is 'One try to deliver one event to one webhook, without its body';
select app.shape_log('webhook_deliveries');
select app.mark_monthly('webhook_deliveries', kept_days => 14);

-- ---------------------------------------------------------------------------------------------------
-- saved_queries: one query of the query console, saved under a name. 18b section 3.5.
-- ---------------------------------------------------------------------------------------------------
create table saved_queries (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations (id) on delete cascade,
  name text not null constraint saved_queries_name_check check (name <> ''),
  query text not null constraint saved_queries_query_check check (query <> ''),
  saved_by uuid,
  saved_via_login_id uuid,
  created_at timestamptz not null default app.now(),
  updated_at timestamptz not null default app.now(),
  constraint saved_queries_org_id_key unique (org_id, id),
  constraint saved_queries_name_key unique (org_id, name),
  constraint saved_queries_saved_by_fkey foreign key (org_id, saved_by)
    references memberships (org_id, id) on delete set null (saved_by)
);
comment on table saved_queries is 'One query of the query console, saved under a name';
select app.shape_org('saved_queries');

-- ---------------------------------------------------------------------------------------------------
-- query_runs: one run of a query by one person. 18b section 3.5. No result. Kept for 90 days.
-- ---------------------------------------------------------------------------------------------------
create table query_runs (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations (id) on delete cascade,
  ran_by uuid not null,
  ran_via_login_id uuid,
  at timestamptz not null default app.now(),
  query text not null,
  -- Empty for a query that returned nothing because it was refused or failed.
  row_count integer constraint query_runs_row_count_check check (row_count >= 0),
  duration_ms integer not null constraint query_runs_duration_ms_check check (duration_ms >= 0),
  created_at timestamptz not null default app.now(),
  constraint query_runs_org_id_key unique (org_id, id),
  constraint query_runs_ran_by_fkey foreign key (org_id, ran_by) references memberships (org_id, id) on delete cascade
);
create index query_runs_person_idx on query_runs (org_id, ran_by, at desc);
create index query_runs_due_idx on query_runs (at);
comment on table query_runs is 'One run of a query by one person, without its result';
select app.shape_log('query_runs');

-- ---------------------------------------------------------------------------------------------------
-- trace_destinations: the outside address that the organization's traces are sent to. 18b section 3.5.
-- ---------------------------------------------------------------------------------------------------
create table trace_destinations (
  org_id uuid primary key references organizations (id) on delete cascade,
  url text not null constraint trace_destinations_url_check check (url like 'https://%'),
  -- Time and cost only, or also what went in and came out.
  carries text not null default 'time_and_cost'
    constraint trace_destinations_carries_check check (carries in ('time_and_cost', 'content')),
  -- The row of connection_secrets that holds the header.
  header_secret_id uuid,
  header_set_at timestamptz,
  set_by uuid,
  set_via_login_id uuid,
  created_at timestamptz not null default app.now(),
  updated_at timestamptz not null default app.now(),
  constraint trace_destinations_set_by_fkey foreign key (org_id, set_by)
    references memberships (org_id, id) on delete set null (set_by),
  constraint trace_destinations_header_check check (header_secret_id is null or header_set_at is not null)
);
comment on table trace_destinations is 'The standing outside address that the organization''s traces are sent to';
select app.shape_org('trace_destinations');

-- ---------------------------------------------------------------------------------------------------
-- ai_providers: one model provider. 22 section 16.1, 18b section 5.8. Its key is in provider_keys.
-- ---------------------------------------------------------------------------------------------------
create table ai_providers (
  id uuid primary key default gen_random_uuid(),
  -- The id of its adapter, such as anthropic or gemini.
  key text not null unique,
  name text not null,
  is_enabled boolean not null default true,
  disabled_at timestamptz,
  disabled_by uuid references identities (id),
  disabled_reason text,
  -- The last live check.
  checked_at timestamptz,
  check_ok boolean,
  check_detail text,
  check_ms integer constraint ai_providers_check_ms_check check (check_ms >= 0),
  -- The platform's own budget at this provider, and the part of it that is already paid for or free.
  budget_period text not null default 'month'
    constraint ai_providers_budget_period_check check (budget_period in ('day', 'month')),
  budget_micros bigint constraint ai_providers_budget_micros_check check (budget_micros >= 0),
  allowance_micros bigint constraint ai_providers_allowance_micros_check check (allowance_micros >= 0),
  created_at timestamptz not null default app.now(),
  updated_at timestamptz not null default app.now(),
  constraint ai_providers_disabled_check check (is_enabled = (disabled_at is null)),
  constraint ai_providers_checked_check check ((checked_at is null) = (check_ok is null))
);
comment on table ai_providers is 'One model provider';
select app.shape_platform('ai_providers');

-- ---------------------------------------------------------------------------------------------------
-- models: one model of one provider. 22 section 16.1.
-- ---------------------------------------------------------------------------------------------------
create table models (
  id uuid primary key default gen_random_uuid(),
  provider_id uuid not null references ai_providers (id),
  -- The provider's own id of the model.
  key text not null,
  tier text not null
    constraint models_tier_check check (tier in ('most_capable', 'balanced', 'fast', 'embedding')),
  -- tools, strict_tools, structured_output, images, prompt_cache, context_tokens, max_output_tokens,
  -- effort_levels, embeddings, batch.
  capabilities jsonb not null constraint models_capabilities_check check (jsonb_typeof(capabilities) = 'object'),
  created_at timestamptz not null default app.now(),
  updated_at timestamptz not null default app.now(),
  constraint models_key_key unique (provider_id, key)
);
create index models_tier_idx on models (tier);
comment on table models is 'One model of one provider, with what it can do';
select app.shape_platform('models');

-- ---------------------------------------------------------------------------------------------------
-- model_routes: one version of the route of one model task. 22 section 16.4, 26 section 7.4.
-- The platform's route has no organization. Only the platform team writes either.
-- ---------------------------------------------------------------------------------------------------
create table model_routes (
  id uuid primary key default gen_random_uuid(),
  org_id uuid references organizations (id) on delete cascade,
  task text not null,
  version integer not null constraint model_routes_version_check check (version > 0),
  kind text not null constraint model_routes_kind_check check (kind in ('fixed', 'rule', 'decision')),
  -- In order: [{"provider": ..., "model": ..., "settings": {"effort": ..., "max_output_tokens": ...}}].
  pairs jsonb not null
    constraint model_routes_pairs_check check (jsonb_typeof(pairs) = 'array' and jsonb_array_length(pairs) > 0),
  -- For the kind rule: conditions, each with the pair to use. The first that holds wins.
  rules jsonb not null default '[]' constraint model_routes_rules_check check (jsonb_typeof(rules) = 'array'),
  deadline_ms integer not null constraint model_routes_deadline_ms_check check (deadline_ms > 0),
  retries integer not null default 2 constraint model_routes_retries_check check (retries >= 0),
  active boolean not null default false,
  -- A draft serves nothing until model.route_set. A shadow run may name it as its candidate.
  draft boolean not null default false,
  is_starting_guess boolean not null default false,
  -- The passing run that let it be made active, or the owner's reason for doing without one.
  eval_run_id uuid,
  gate_override_reason text,
  gate_overridden_by uuid references identities (id),
  -- Empty for a route that came with the seed.
  changed_by uuid references identities (id),
  note text not null default '',
  activated_at timestamptz,
  created_at timestamptz not null default app.now(),
  updated_at timestamptz not null default app.now(),
  constraint model_routes_version_key unique nulls not distinct (org_id, task, version),
  constraint model_routes_draft_check check (not (active and draft)),
  constraint model_routes_rules_kind_check check (kind = 'rule' or jsonb_array_length(rules) = 0),
  constraint model_routes_override_check check ((gate_override_reason is null) = (gate_overridden_by is null))
);
create unique index model_routes_one_active_idx on model_routes (org_id, task) nulls not distinct where active;
create index model_routes_task_idx on model_routes (task, version desc);
comment on table model_routes is 'One version of the route of one model task';
select app.shape_org('model_routes', admin_read => 'all', admin_write => 'named', platform_rows => 'shared',
  api_write => false);

-- ---------------------------------------------------------------------------------------------------
-- prices: the price of one kind of token of one model from one date. 22 section 16.7.
-- A correction for a date that has a price already is a new row too, and marks the wrong one as replaced.
-- ---------------------------------------------------------------------------------------------------
create table prices (
  id uuid primary key default gen_random_uuid(),
  model_id uuid not null references models (id),
  token_kind text not null
    constraint prices_token_kind_check
    check (token_kind in ('input', 'output', 'cache_read', 'cache_write', 'reasoning')),
  -- The price of a call in a batch, where the provider asks less for one.
  is_batch boolean not null default false,
  starts_on date not null,
  -- The size step: it holds for a prompt of at least this many tokens.
  from_input_tokens bigint not null default 0
    constraint prices_from_input_tokens_check check (from_input_tokens >= 0),
  -- For a million tokens, because one token can cost less than a millionth of a dollar.
  price_per_million_micros bigint not null
    constraint prices_price_per_million_micros_check check (price_per_million_micros >= 0),
  replaced_at timestamptz,
  set_by uuid references identities (id),
  created_at timestamptz not null default app.now(),
  updated_at timestamptz not null default app.now()
);
create unique index prices_one_idx on prices (model_id, token_kind, is_batch, from_input_tokens, starts_on)
  where replaced_at is null;
comment on table prices is 'The price of one kind of token of one model from one date';
select app.shape_platform('prices');

-- ---------------------------------------------------------------------------------------------------
-- shadow_runs: one trial of a candidate beside the live one. 22 section 16.8, 16 section 11.3.
-- The worker ends it when its date comes or its cost is spent, so the main role writes too.
-- ---------------------------------------------------------------------------------------------------
create table shadow_runs (
  id uuid primary key default gen_random_uuid(),
  task text not null,
  -- The candidate: a route, a version of an instruction layer, or a version of a playbook.
  candidate_route_id uuid references model_routes (id) on delete cascade,
  candidate_instruction_version_id uuid,
  candidate_playbook_version_id uuid,
  -- The route that serves while it runs.
  live_route_id uuid references model_routes (id) on delete set null,
  live_share numeric(5, 4) not null default 0.20
    constraint shadow_runs_live_share_check check (live_share > 0 and live_share <= 1),
  cost_ceiling_micros bigint not null
    constraint shadow_runs_cost_ceiling_micros_check check (cost_ceiling_micros > 0),
  spent_micros bigint not null default 0 constraint shadow_runs_spent_micros_check check (spent_micros >= 0),
  started_by uuid references identities (id),
  started_at timestamptz not null default app.now(),
  ends_at timestamptz not null,
  ended_at timestamptz,
  how_ended text
    constraint shadow_runs_how_ended_check check (how_ended in ('end_date', 'cost_ceiling', 'by_hand')),
  ended_by uuid references identities (id),
  created_at timestamptz not null default app.now(),
  updated_at timestamptz not null default app.now(),
  constraint shadow_runs_candidate_check
    check (num_nonnulls(candidate_route_id, candidate_instruction_version_id, candidate_playbook_version_id) = 1),
  constraint shadow_runs_ends_check check (ends_at > started_at and ends_at <= started_at + interval '7 days'),
  constraint shadow_runs_ended_check check ((ended_at is null) = (how_ended is null))
);
create index shadow_runs_task_idx on shadow_runs (task, started_at desc);
create index shadow_runs_candidate_route_idx on shadow_runs (candidate_route_id);
create index shadow_runs_live_route_idx on shadow_runs (live_route_id);
create index shadow_runs_due_idx on shadow_runs (ends_at) where ended_at is null;
comment on table shadow_runs is 'One trial of a candidate route or instruction version beside the live one';
select app.shape_platform('shadow_runs', api_write => true);

-- ---------------------------------------------------------------------------------------------------
-- shadow_calls: one sampled live call, sent again to the candidate. 22 section 16.8. No text.
-- The two calls are rows of model_calls, which is partitioned, so each is named by its id and its time.
-- ---------------------------------------------------------------------------------------------------
create table shadow_calls (
  id uuid primary key default gen_random_uuid(),
  shadow_run_id uuid not null references shadow_runs (id) on delete cascade,
  -- The organization of the live call, behind whose wall the candidate's answer is.
  org_id uuid references organizations (id) on delete cascade,
  live_call_id uuid not null,
  live_call_at timestamptz not null,
  -- Empty until the candidate was called.
  candidate_call_id uuid,
  candidate_call_at timestamptz,
  -- The grader is not told which answer is which. first is the live answer unless this is true.
  candidate_was_first boolean,
  grade text constraint shadow_calls_grade_check check (grade in ('first', 'second', 'same')),
  graded_at timestamptz,
  -- The candidate's less the live call's.
  cost_difference_micros bigint,
  ms_difference integer,
  created_at timestamptz not null default app.now(),
  updated_at timestamptz not null default app.now(),
  constraint shadow_calls_org_id_key unique (org_id, id),
  constraint shadow_calls_once_key unique (shadow_run_id, live_call_id),
  constraint shadow_calls_candidate_check check ((candidate_call_id is null) = (candidate_call_at is null)),
  constraint shadow_calls_grade_set_check check (
    (grade is null) = (graded_at is null)
    and (grade is null or (candidate_was_first is not null and candidate_call_id is not null))
  )
);
create index shadow_calls_ungraded_idx on shadow_calls (created_at) where grade is null;
comment on table shadow_calls is 'One sampled live call, sent again to the candidate, with its grade';
select app.shape_platform('shadow_calls', api_write => true);

-- ---------------------------------------------------------------------------------------------------
-- feature_switches: one switch, for everyone or for one organization. 25 section 12, 23 section 18.
-- The kill switches and the suspensions are rows here. For them, on means stopped.
-- Every change is a row of audit_log, from which switch.history is read.
-- ---------------------------------------------------------------------------------------------------
create table feature_switches (
  id uuid primary key default gen_random_uuid(),
  key text not null constraint feature_switches_key_check check (key <> ''),
  org_id uuid references organizations (id) on delete cascade,
  mailbox_id uuid,
  is_on boolean not null,
  reason text not null default '',
  -- Empty for a switch that came with the seed.
  set_by uuid references identities (id),
  set_at timestamptz not null default app.now(),
  created_at timestamptz not null default app.now(),
  updated_at timestamptz not null default app.now(),
  constraint feature_switches_one_key unique nulls not distinct (key, org_id, mailbox_id),
  constraint feature_switches_mailbox_check check ((key = 'abuse.mailbox_suspend') = (mailbox_id is not null)),
  constraint feature_switches_org_check
    check (key not in ('kill.org_agents', 'abuse.sending_suspend', 'abuse.suspend', 'abuse.mailbox_suspend')
      or org_id is not null),
  constraint feature_switches_platform_check
    check (key not in ('kill.outbound', 'kill.browser', 'read_only', 'mcp') or org_id is null)
);
create index feature_switches_org_idx on feature_switches (org_id) where org_id is not null;
comment on table feature_switches is 'One switch, for everyone, for one organization or for one mailbox';
select app.shape_platform('feature_switches');

-- ---------------------------------------------------------------------------------------------------
-- plan_limits: one limit of one plan, or of one organization. 18b section 5.2.
--   plan      what the plan gives. plan.save writes it
--   assigned  the organization's copy, made by plan.assign, so a change of the plan does not reach it before
--             the plan is assigned again
--   own       what plan.limit_set gave one organization, above or below its plan. It wins
-- ---------------------------------------------------------------------------------------------------
create table plan_limits (
  id uuid primary key default gen_random_uuid(),
  source text not null constraint plan_limits_source_check check (source in ('plan', 'assigned', 'own')),
  plan text,
  org_id uuid references organizations (id) on delete cascade,
  key text not null constraint plan_limits_key_check check (key <> ''),
  -- In the unit of the limit: a count, bytes, or millionths of a dollar. Empty: no limit.
  value bigint constraint plan_limits_value_check check (value >= 0),
  reason text not null default '',
  set_by uuid references identities (id),
  created_at timestamptz not null default app.now(),
  updated_at timestamptz not null default app.now(),
  constraint plan_limits_one_key unique nulls not distinct (source, plan, org_id, key),
  constraint plan_limits_of_check
    check ((source <> 'own') = (plan is not null) and (source <> 'plan') = (org_id is not null))
);
create unique index plan_limits_org_idx on plan_limits (org_id, key, source) where org_id is not null;
comment on table plan_limits is 'One limit of one plan, or of one organization';
select app.shape_platform('plan_limits');

-- ---------------------------------------------------------------------------------------------------
-- customer_notes: one note of the platform's team about one organization. 18b section 5.2, 20 section 4.
-- No route of the main app returns it.
-- ---------------------------------------------------------------------------------------------------
create table customer_notes (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations (id) on delete cascade,
  note text not null constraint customer_notes_note_check check (btrim(note) <> ''),
  added_by uuid not null references identities (id),
  created_at timestamptz not null default app.now()
);
create index customer_notes_org_idx on customer_notes (org_id, created_at desc);
comment on table customer_notes is 'One note of the platform''s team about one organization';
select app.shape_org('customer_notes', admin_read => 'all', admin_write => 'named', api_write => false);

-- ---------------------------------------------------------------------------------------------------
-- abuse_flags: one flag raised on one organization. 23 section 18, 18b section 5.3. Counts, never a message.
-- The mail sync raises it, through app.raise_abuse_flag.
-- ---------------------------------------------------------------------------------------------------
create table abuse_flags (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations (id) on delete cascade,
  kind text not null
    constraint abuse_flags_kind_check
    check (kind in ('bounces', 'complaints', 'outbound_volume', 'mailboxes_paused')),
  mailbox_id uuid,
  -- What was counted, and the level it passed.
  counts jsonb not null constraint abuse_flags_counts_check check (jsonb_typeof(counts) = 'object'),
  level_passed jsonb not null constraint abuse_flags_level_passed_check check (jsonb_typeof(level_passed) = 'object'),
  raised_at timestamptz not null default app.now(),
  state text not null default 'open' constraint abuse_flags_state_check check (state in ('open', 'resolved')),
  resolved_at timestamptz,
  resolved_by uuid references identities (id),
  note text,
  created_at timestamptz not null default app.now(),
  updated_at timestamptz not null default app.now(),
  constraint abuse_flags_resolved_check check (
    (state = 'resolved') = (resolved_at is not null) and (state = 'resolved') = (note is not null)
  )
);
create unique index abuse_flags_one_open_idx on abuse_flags (org_id, kind, mailbox_id) nulls not distinct
  where state = 'open';
create index abuse_flags_state_idx on abuse_flags (state, raised_at desc);
create index abuse_flags_org_idx on abuse_flags (org_id, raised_at desc);
comment on table abuse_flags is 'One flag raised on one organization''s sending, as counts';
-- org_id is required, and the shape platform refuses that. The flag belongs to the platform all the same: the
-- main role reads those of its organization, and only the admin app changes one or reads them all.
select app.shape_org('abuse_flags', admin_read => 'all', admin_write => 'named', api_write => false);

-- The mail sync raises a flag on the organization it works for. One that is open already gets the new counts.
create function app.raise_abuse_flag(of_kind text, of_mailbox_id uuid, the_counts jsonb, the_level_passed jsonb)
returns uuid
language sql security definer set search_path = pg_catalog, public, app, pg_temp as $$
  insert into abuse_flags (org_id, kind, mailbox_id, counts, level_passed)
  values (app.org_id(), of_kind, of_mailbox_id, the_counts, the_level_passed)
  on conflict (org_id, kind, mailbox_id) where state = 'open'
  do update set counts = excluded.counts, level_passed = excluded.level_passed
  returning id
$$;
select app.expose('app.raise_abuse_flag(text, uuid, jsonb, jsonb)', 'superseo_api');

-- ---------------------------------------------------------------------------------------------------
-- platform_staff: one person of the platform's own team. 24 section 12, 02 section 2.
-- ---------------------------------------------------------------------------------------------------
create table platform_staff (
  id uuid primary key default gen_random_uuid(),
  email citext not null unique,
  -- Empty until the invited person signs in.
  identity_id uuid unique references identities (id),
  role text not null constraint platform_staff_role_check check (role in ('support', 'scoped', 'admin', 'owner')),
  -- The organizations a scoped admin sees.
  scope_org_ids uuid[] not null default '{}',
  state text not null default 'invited'
    constraint platform_staff_state_check check (state in ('invited', 'active', 'removed')),
  invited_by uuid references identities (id),
  invited_at timestamptz not null default app.now(),
  joined_at timestamptz,
  removed_at timestamptz,
  removed_by uuid references identities (id),
  last_sign_in_at timestamptz,
  created_at timestamptz not null default app.now(),
  updated_at timestamptz not null default app.now(),
  constraint platform_staff_scope_check check (role = 'scoped' or cardinality(scope_org_ids) = 0),
  constraint platform_staff_active_check
    check (state <> 'active' or (identity_id is not null and joined_at is not null)),
  constraint platform_staff_removed_check check ((state = 'removed') = (removed_at is not null))
);
comment on table platform_staff is 'One person of the platform''s own team, with their admin role';
select app.shape_platform('platform_staff');

-- ---------------------------------------------------------------------------------------------------
-- platform_approvals: one request for a person line of the admin registry. 24 section 12, 18b section 5.2.
-- ---------------------------------------------------------------------------------------------------
create table platform_approvals (
  id uuid primary key default gen_random_uuid(),
  operation text not null,
  -- The name stays when the approved operation deleted the organization.
  org_id uuid references organizations (id) on delete set null,
  org_name text not null default '',
  -- The exact input, which runs when it is approved, and its hash. Ids and names, never content.
  input jsonb not null constraint platform_approvals_input_check check (jsonb_typeof(input) = 'object'),
  input_hash bytea not null,
  asked_by uuid not null references identities (id),
  asked_via_login_id uuid,
  asked_at timestamptz not null default app.now(),
  reason text not null default '',
  state text not null default 'pending'
    constraint platform_approvals_state_check
    check (state in ('pending', 'approved', 'rejected', 'expired', 'used')),
  expires_at timestamptz not null default app.now() + interval '7 days',
  decided_by uuid references identities (id),
  decided_at timestamptz,
  decided_reason text,
  used_at timestamptz,
  created_at timestamptz not null default app.now(),
  updated_at timestamptz not null default app.now(),
  -- An expired one was decided when it was approved and not used in time.
  constraint platform_approvals_decided_check check (
    (decided_at is null) = (decided_by is null)
    and case state when 'pending' then decided_at is null when 'expired' then true else decided_at is not null end
  ),
  constraint platform_approvals_rejected_check check (state <> 'rejected' or decided_reason is not null),
  constraint platform_approvals_used_check check ((state = 'used') = (used_at is not null))
);
create unique index platform_approvals_one_open_idx on platform_approvals (operation, input_hash)
  where state = 'pending';
create index platform_approvals_state_idx on platform_approvals (state, asked_at desc);
create index platform_approvals_org_idx on platform_approvals (org_id);
create index platform_approvals_due_idx on platform_approvals (expires_at) where state in ('pending', 'approved');
comment on table platform_approvals is 'One request for a person line of the admin registry';
select app.shape_platform('platform_approvals');

-- ---------------------------------------------------------------------------------------------------
-- job_acks: one failed job that a person of the platform looked at, with the note. 18b section 5.1, 20 (job.ack).
-- The jobs themselves are in the queue's own schema, which has no place for it. A job that is queued again with
-- job.retry loses the mark, so that a new failure is seen.
-- ---------------------------------------------------------------------------------------------------
create table job_acks (
  id uuid primary key default gen_random_uuid(),
  -- The queue's number of the job.
  job_id bigint not null unique,
  note text not null constraint job_acks_note_check check (btrim(note) <> ''),
  acked_by uuid not null references identities (id),
  acked_via_login_id uuid,
  acked_at timestamptz not null default app.now(),
  created_at timestamptz not null default app.now(),
  updated_at timestamptz not null default app.now()
);
comment on table job_acks is 'One failed job that a person of the platform looked at';
select app.shape_platform('job_acks');

-- ---------------------------------------------------------------------------------------------------
-- platform_settings: one setting that holds for the whole platform. 24 section 11, and the values set with
-- runner.policy_set, abuse.limit_set, level.default_set and job.schedule_set.
-- ---------------------------------------------------------------------------------------------------
create table platform_settings (
  id uuid primary key default gen_random_uuid(),
  key text not null unique,
  value jsonb not null,
  -- Empty for a value that came with the seed.
  changed_by uuid references identities (id),
  changed_at timestamptz not null default app.now(),
  created_at timestamptz not null default app.now(),
  updated_at timestamptz not null default app.now()
);
comment on table platform_settings is 'One setting that holds for the whole platform';
select app.shape_platform('platform_settings');

-- The ceiling that a new organization starts with (16 section 13). It follows the plan: the setting
-- level.default, which level.default_set writes, is an object of a level for each plan's key, and under
-- "default" the level for every other plan. Without it, the default of the column. The main app adds the row,
-- so whatever ceiling it writes there is replaced.
create function app.start_level_ceiling() returns trigger
language plpgsql as $$
begin
  new.level_ceiling := coalesce(
    (select coalesce(s.value ->> o.plan, s.value ->> 'default')
     from public.platform_settings s, public.organizations o
     where s.key = 'level.default' and o.id = new.org_id),
    'summaries');
  new.level_ceiling_overrides := '{}';
  return new;
end
$$;
create trigger start_level_ceiling before insert on org_settings for each row
  when (current_user = 'superseo_api') execute function app.start_level_ceiling();

-- ---------------------------------------------------------------------------------------------------
-- provider_notices: one notice a provider sent about the platform's own sending. 18b section 5.3.
-- Dates and kinds, never a customer's message. The worker reads the notices, so the main role writes too.
-- ---------------------------------------------------------------------------------------------------
create table provider_notices (
  id uuid primary key default gen_random_uuid(),
  provider text not null,
  kind text not null,
  noticed_on date not null,
  -- The provider's own id of the notice, by which a second copy is known.
  provider_ref text,
  org_id uuid references organizations (id) on delete cascade,
  mailbox_id uuid,
  state text not null default 'new' constraint provider_notices_state_check check (state in ('new', 'read')),
  read_at timestamptz,
  read_by uuid references identities (id),
  created_at timestamptz not null default app.now(),
  updated_at timestamptz not null default app.now(),
  constraint provider_notices_ref_key unique (provider, provider_ref),
  constraint provider_notices_mailbox_check check (mailbox_id is null or org_id is not null),
  constraint provider_notices_read_check check ((state = 'read') = (read_at is not null))
);
create index provider_notices_newest_idx on provider_notices (state, noticed_on desc);
create index provider_notices_org_idx on provider_notices (org_id) where org_id is not null;
comment on table provider_notices is 'One notice a provider sent about the platform''s own sending';
select app.shape_platform('provider_notices', api_write => true);

-- ---------------------------------------------------------------------------------------------------
-- releases: one release of the servers, an app or the runner. 25 section 6, 24 section 11.
-- ---------------------------------------------------------------------------------------------------
create table releases (
  id uuid primary key default gen_random_uuid(),
  kind text not null constraint releases_kind_check check (kind in ('server', 'web', 'phone', 'runner')),
  version text not null default '',
  commit_sha text not null,
  -- Each image by its name, with its digest.
  images jsonb not null default '{}' constraint releases_images_check check (jsonb_typeof(images) = 'object'),
  -- The migrations it ran.
  migrations text[] not null default '{}',
  -- A deploy of the images of an earlier release.
  is_rollback boolean not null default false,
  notes text not null default '',
  released_by uuid references identities (id),
  released_at timestamptz not null default app.now(),
  -- For a release of the runner.
  channel text,
  signature text,
  signing_key_id text,
  state text constraint releases_state_check check (state in ('offered', 'withdrawn')),
  withdrawn_at timestamptz,
  withdrawn_by uuid references identities (id),
  created_at timestamptz not null default app.now(),
  updated_at timestamptz not null default app.now(),
  constraint releases_runner_check check (
    case when kind = 'runner'
      then version <> '' and channel is not null and signature is not null and state is not null
      else channel is null and signature is null and signing_key_id is null and state is null end
  ),
  constraint releases_withdrawn_check check ((state is not distinct from 'withdrawn') = (withdrawn_at is not null))
);
create unique index releases_offered_idx on releases (channel, version) where state = 'offered';
create index releases_newest_idx on releases (kind, released_at desc);
comment on table releases is 'One release of the servers, an app or the runner';
select app.shape_platform('releases');

-- ---------------------------------------------------------------------------------------------------
-- What has to look past a policy. Each function does one thing.
-- ---------------------------------------------------------------------------------------------------

-- The server that the calling API serves, as mcp_logins and api_tokens write it.
create function app.mcp_server() returns text
language sql stable parallel safe as $$ select case when app.is_admin_app() then 'admin' else 'main' end $$;
select app.expose('app.mcp_server()', 'superseo_api', 'superseo_admin');

-- Every request with a cookie, before there is a caller. A session of the other app is not found.
create function app.session_by_hash(wanted_hash bytea)
returns table (
  id uuid, identity_id uuid, identity_state text, kind text, current_org_id uuid,
  signed_in_at timestamptz, last_used_at timestamptz, expires_at timestamptz
)
language sql stable security definer set search_path = pg_catalog, public, app, pg_temp as $$
  select s.id, s.identity_id, i.state, s.kind, s.current_org_id, s.signed_in_at, s.last_used_at, s.expires_at
  from sessions s join identities i on i.id = s.identity_id
  where s.id_hash = wanted_hash and s.app = app.app()
$$;
select app.expose('app.session_by_hash(bytea)', 'superseo_api', 'superseo_admin');

-- member.remove: the sessions of a member who was just removed from the caller's organization.
create function app.end_sessions_of_member(removed_membership_id uuid) returns void
language sql security definer set search_path = pg_catalog, public, app, pg_temp as $$
  delete from sessions s using memberships m
  where m.id = removed_membership_id and m.org_id = app.org_id() and m.state = 'removed'
    and s.identity_id = m.identity_id and s.app = 'app'
$$;
select app.expose('app.end_sessions_of_member(uuid)', 'superseo_api');

-- staff.remove: the admin sessions of a person who was just removed from the team.
create function app.end_sessions_of_staff(removed_staff_id uuid) returns void
language sql security definer set search_path = pg_catalog, public, app, pg_temp as $$
  delete from sessions s using platform_staff p
  where p.id = removed_staff_id and p.state = 'removed' and s.identity_id = p.identity_id and s.app = 'admin'
$$;
select app.expose('app.end_sessions_of_staff(uuid)', 'superseo_admin');

-- Every call through a connector, before there is a caller. A token of the other server is not found.
create function app.token_by_hash(wanted_hash bytea)
returns table (
  id uuid, org_id uuid, identity_id uuid, identity_state text, kind text, level text, state text,
  expires_at timestamptz, exchanged_at timestamptz,
  login_id uuid, login_state text, login_expires_at timestamptz, client_id uuid, client_name text
)
language sql stable security definer set search_path = pg_catalog, public, app, pg_temp as $$
  select t.id, t.org_id, t.identity_id, i.state, t.kind, t.level, t.state, t.expires_at, t.exchanged_at,
    l.id, l.state, l.expires_at, c.id, c.name
  from api_tokens t
  join identities i on i.id = t.identity_id
  left join mcp_logins l on l.id = t.login_id
  left join mcp_clients c on c.id = l.client_id
  where t.token_hash = wanted_hash and t.server = app.mcp_server()
$$;
select app.expose('app.token_by_hash(bytea)', 'superseo_api', 'superseo_admin');

-- The token endpoint: the login that an authorization code belongs to. The client brings no organization.
create function app.login_by_code(wanted_hash bytea)
returns table (
  id uuid, org_id uuid, identity_id uuid, client_id uuid, level text, state text, redirect_uri text,
  resource text, code_challenge text, code_expires_at timestamptz, code_used_at timestamptz
)
language sql stable security definer set search_path = pg_catalog, public, app, pg_temp as $$
  select l.id, l.org_id, l.identity_id, l.client_id, l.level, l.state, l.redirect_uri,
    l.resource, l.code_challenge, l.code_expires_at, l.code_used_at
  from mcp_logins l
  where l.code_hash = wanted_hash and l.server = app.mcp_server()
$$;
select app.expose('app.login_by_code(bytea)', 'superseo_api', 'superseo_admin');

-- The approval page: a request that nobody has taken, or that the calling person took.
create function app.login_request(wanted_id uuid)
returns table (
  id uuid, client_id uuid, requested_level text, redirect_uri text, resource text, client_state text,
  asked_at timestamptz, expires_at timestamptz
)
language sql stable security definer set search_path = pg_catalog, public, app, pg_temp as $$
  select l.id, l.client_id, l.requested_level, l.redirect_uri, l.resource, l.client_state, l.asked_at, l.expires_at
  from mcp_logins l
  where l.id = wanted_id and l.server = app.mcp_server() and l.state = 'pending'
    and (l.identity_id is null or l.identity_id = app.identity_id())
$$;
select app.expose('app.login_request(uuid)', 'superseo_api', 'superseo_admin');

-- mcp.login_approve on the main server: binds an open request to the calling person and the organization they
-- picked. It stays pending, and from then on the row is the organization's.
create function app.take_login_request(wanted_id uuid) returns boolean
language sql security definer set search_path = pg_catalog, public, app, pg_temp as $$
  with taken as (
    update mcp_logins l set org_id = m.org_id, identity_id = m.identity_id
    from memberships m
    where l.id = wanted_id and l.server = 'main' and l.state = 'pending' and l.org_id is null
      and l.expires_at > app.now()
      and m.org_id = app.org_id() and m.identity_id = app.identity_id() and m.state = 'active'
    returning 1
  )
  select exists (select from taken)
$$;
select app.expose('app.take_login_request(uuid)', 'superseo_api');

-- mcp.login_refuse on the main server: a request that no organization was picked for.
create function app.refuse_login_request(wanted_id uuid) returns boolean
language sql security definer set search_path = pg_catalog, public, app, pg_temp as $$
  with refused as (
    update mcp_logins l set state = 'refused', identity_id = app.identity_id()
    where l.id = wanted_id and l.server = 'main' and l.state = 'pending' and l.org_id is null
      and app.identity_id() is not null
    returning 1
  )
  select exists (select from refused)
$$;
select app.expose('app.refuse_login_request(uuid)', 'superseo_api');

-- The sweep: requests that no one answered in 10 minutes. One that a person took belongs to an organization, and
-- the sweep of that organization refuses it, with its event.
create function app.refuse_unanswered_logins(at timestamptz) returns bigint
language sql security definer set search_path = pg_catalog, public, app, pg_temp as $$
  with refused as (
    update mcp_logins l set state = 'refused'
    where l.org_id is null and l.state = 'pending' and l.expires_at <= at
    returning 1
  )
  select count(*) from refused
$$;
select app.expose('app.refuse_unanswered_logins(timestamptz)', 'superseo_system');

-- The sweep: logins of the admin server that ran out, and its tokens, which no organization's sweep sees.
create function app.expire_admin_logins(at timestamptz) returns bigint
language sql security definer set search_path = pg_catalog, public, app, pg_temp as $$
  with expired as (
    update mcp_logins l set state = 'expired'
    where l.org_id is null and l.server = 'admin' and l.state = 'active' and l.expires_at <= at
    returning l.id
  ), tokens as (
    update api_tokens t set state = 'expired'
    where t.org_id is null and t.state = 'active'
      and (t.expires_at <= at or t.login_id in (select id from expired))
  ), logged as (
    insert into audit_log (operation, record_kind, record_id, caller_kind, job_kind, outcome)
    select 'sweep.timers', 'mcp_login', id, 'job', 'sweep.timers', 'ok' from expired
  ), told as (
    insert into events (name, record_kind, record_id, state_before, state_after, caller_kind, job_kind)
    select 'login.expired', 'mcp_login', id, 'active', 'expired', 'job', 'sweep.timers' from expired
  )
  select count(*) from expired
$$;
select app.expose('app.expire_admin_logins(timestamptz)', 'superseo_system');

-- The sweep: "View as" sessions whose 30 minutes are over. The customer's access log says how long each lasted.
create function app.end_lapsed_support_sessions(at timestamptz) returns bigint
language sql security definer set search_path = pg_catalog, public, app, pg_temp as $$
  with ended as (
    update support_sessions s set ended_at = s.ends_at, how_ended = 'ran_out'
    where s.ended_at is null and s.ends_at <= at
    returning s.*
  ), logged as (
    insert into access_log (org_id, kind, caller_kind, identity_id, person_name, job_kind, support_session_id,
      support_step, reason, duration_seconds)
    select e.org_id, 'support_session', 'job', e.identity_id, i.name, 'sweep.timers', e.id,
      'ended', e.reason, extract(epoch from e.ends_at - e.started_at)::integer
    from ended e join identities i on i.id = e.identity_id
    where e.org_id is not null
  )
  select count(*) from ended
$$;
select app.expose('app.end_lapsed_support_sessions(timestamptz)', 'superseo_system');

-- The sweep: requests for a person line that nobody answered, or whose yes was not used, in time.
create function app.expire_platform_approvals(at timestamptz) returns bigint
language sql security definer set search_path = pg_catalog, public, app, pg_temp as $$
  with expired as (
    update platform_approvals p set state = 'expired'
    where p.state in ('pending', 'approved') and p.expires_at <= at
    returning 1
  )
  select count(*) from expired
$$;
select app.expose('app.expire_platform_approvals(timestamptz)', 'superseo_system');

-- The event of a change to a rulebook entry: once for the platform, and once in each organization that has a
-- product tied to that place (21 section 25.1). Only the caller's own organization reads who caused it. The admin
-- app calls it for what it changes. The main app reaches it through app.venue_mark_due alone.
create function app.tell_of_venue(
  venue uuid, event_name text, was text, became text, by_job text default null
) returns void
language plpgsql security definer set search_path = pg_catalog, public, app, pg_temp as $$
begin
  if event_name not in ('venue.check_due', 'venue.verified', 'venue.provisional', 'venue.changed', 'venue.unverified') then
    raise exception '% is not an event of a rulebook entry', event_name;
  end if;
  insert into events (org_id, name, record_kind, record_id, state_before, state_after, caller_kind, identity_id,
    agent_type, run_id, job_kind)
  select t.org_id, event_name, 'venue', venue, was, became,
    case when t.is_own then coalesce(app.caller_kind(), 'job') else 'job' end,
    case when t.is_own then app.identity_id() end,
    case when t.is_own then app.agent_type() end,
    case when t.is_own then app.run_id() end,
    by_job
  from (
    select o.org_id, o.org_id is not distinct from app.org_id() as is_own
    from (
      select null::uuid as org_id
      union select app.org_id()
      union select p.org_id from product_venues p where p.venue_id = venue
    ) o
  ) t
  order by t.org_id nulls first;
end
$$;
select app.expose('app.tell_of_venue(uuid, text, text, text, text)', 'superseo_admin');

-- The sweep: rulebook entries whose verify_every_days passed come due, and one that stayed due for 14 days
-- becomes unverified (16 section 12). It gives each entry that changed, with its new state.
create function app.sweep_venues(at timestamptz) returns table (venue_id uuid, verify_state text)
language plpgsql security definer set search_path = pg_catalog, public, app, pg_temp as $$
begin
  for venue_id in
    update venues v set verify_state = 'unverified', due_at = null
    where v.verify_state = 'due' and v.due_at <= at - interval '14 days'
    returning v.id
  loop
    verify_state := 'unverified';
    perform app.tell_of_venue(venue_id, 'venue.unverified', 'due', verify_state, 'sweep.timers');
    return next;
  end loop;
  for venue_id in
    update venues v set verify_state = 'due',
      due_at = v.last_verified_at + make_interval(days => v.verify_every_days)
    where v.verify_state = 'verified' and v.last_verified_at + make_interval(days => v.verify_every_days) <= at
    returning v.id
  loop
    verify_state := 'due';
    perform app.tell_of_venue(venue_id, 'venue.check_due', 'verified', verify_state, 'sweep.timers');
    return next;
  end loop;
end
$$;
select app.expose('app.sweep_venues(timestamptz)', 'superseo_system');

-- Clients that registered 7 days ago and have no login.
create function app.remove_unused_clients(at timestamptz) returns bigint
language sql security definer set search_path = pg_catalog, public, app, pg_temp as $$
  with removed as (
    delete from mcp_clients c
    where c.created_at <= at - interval '7 days'
      and not exists (select from mcp_logins l where l.client_id = c.id)
    returning 1
  )
  select count(*) from removed
$$;
select app.expose('app.remove_unused_clients(timestamptz)', 'superseo_system');

-- Sessions that are over: by their age, or left unused for 14 days in the main app and 1 hour in the admin app.
create function app.expire_sessions(at timestamptz) returns bigint
language sql security definer set search_path = pg_catalog, public, app, pg_temp as $$
  with expired as (
    delete from sessions s
    where s.expires_at <= at
      or s.last_used_at <= at - case when s.app = 'admin' then interval '1 hour' else interval '14 days' end
    returning 1
  )
  select count(*) from expired
$$;
select app.expose('app.expire_sessions(timestamptz)', 'superseo_system');

create function app.expire_idempotency_keys(at timestamptz) returns bigint
language sql security definer set search_path = pg_catalog, public, app, pg_temp as $$
  with expired as (delete from idempotency_keys k where k.expires_at <= at returning 1)
  select count(*) from expired
$$;
select app.expose('app.expire_idempotency_keys(timestamptz)', 'superseo_system');

-- The history of the query console, which is kept for 90 days.
create function app.expire_query_runs(before_at timestamptz) returns bigint
language sql security definer set search_path = pg_catalog, public, app, pg_temp as $$
  with expired as (delete from query_runs q where q.at <= before_at - interval '90 days' returning 1)
  select count(*) from expired
$$;
select app.expose('app.expire_query_runs(timestamptz)', 'superseo_system');

-- The stored answer of a write that has no organization, for the calling app alone.
create function app.answer_without_org(wanted_caller text, wanted_key text)
returns table (operation text, body_hash bytea, answer jsonb, expires_at timestamptz)
language sql stable security definer set search_path = pg_catalog, public, app, pg_temp as $$
  select k.operation, k.body_hash, k.answer, k.expires_at from idempotency_keys k
  where k.org_id is null and k.app = app.app() and k.caller = wanted_caller and k.key = wanted_key
$$;
select app.expose('app.answer_without_org(text, text)', 'superseo_api', 'superseo_admin');

-- Keeps such an answer. False when a live one is there already: the write lost a race and is rolled back.
create function app.keep_answer_without_org(
  by_caller text, by_key text, for_operation text, of_body_hash bytea, the_answer jsonb
) returns boolean
language sql security definer set search_path = pg_catalog, public, app, pg_temp as $$
  with kept as (
    insert into idempotency_keys as k (org_id, app, caller, key, operation, body_hash, answer)
    values (null, app.app(), by_caller, by_key, for_operation, of_body_hash, the_answer)
    on conflict (org_id, app, caller, key) do update
      set operation = excluded.operation, body_hash = excluded.body_hash, answer = excluded.answer,
        expires_at = excluded.expires_at, created_at = excluded.created_at
      where k.expires_at <= app.now()
    returning 1
  )
  select exists (select from kept)
$$;
select app.expose('app.keep_answer_without_org(text, text, text, bytea, jsonb)', 'superseo_api', 'superseo_admin');

-- The dispatcher: what was not handed on yet, each organization's in the order of its numbers.
create function app.events_to_publish(at_most integer) returns setof events
language sql stable security definer set search_path = pg_catalog, public, app, pg_temp as $$
  select * from events e where e.published_at is null order by e.at, e.org_id, e.number limit at_most
$$;
select app.expose('app.events_to_publish(integer)', 'superseo_system');

create function app.mark_events_published(event_ids uuid[]) returns void
language sql security definer set search_path = pg_catalog, public, app, pg_temp as $$
  update events e set published_at = app.now() where e.published_at is null and e.id = any (event_ids)
$$;
select app.expose('app.mark_events_published(uuid[])', 'superseo_system');

-- The nightly hash of one day's rows of one log, in UTC, which is written to R2 beside the backup. A column
-- that is added later is empty in an old row and is left out, so the hash of an old day stays the same.
create function app.log_day_hash(log_name text, day date) returns table (row_count bigint, hash text)
language plpgsql stable security definer
set search_path = pg_catalog, public, app, pg_temp set timezone = 'UTC' as $$
begin
  if log_name not in ('audit_log', 'access_log', 'mcp_calls', 'security_events') then
    raise exception '% is not a log', log_name;
  end if;
  return query execute format(
    'select count(*),
       encode(sha256(convert_to(coalesce(string_agg(r.h, '''' order by r.at, r.id), ''''), ''UTF8'')), ''hex'')
     from (select l.at, l.id, encode(sha256(convert_to(jsonb_strip_nulls(to_jsonb(l))::text, ''UTF8'')), ''hex'') as h
       from public.%I l where l.at >= $1::timestamp at time zone ''UTC''
         and l.at < ($1 + 1)::timestamp at time zone ''UTC'') r', log_name) using day;
end
$$;
select app.expose('app.log_day_hash(text, date)', 'superseo_system');
