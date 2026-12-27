-- Outreach and the CRM: chapter 27 section 12, with the fields of chapter 14 sections 3 to 7, the states of
-- chapter 21 sections 10 to 13 and the walls of chapter 24 section 2.
--
-- "The lead's organization" never means the customer. Every table here is a customer's table. The four
-- walled ones are lead_people, sequence_messages, mail_threads and mail_messages.
-- References to tables of other areas are in 0991_fks_outreach.sql.

-- ---------------------------------------------------------------------------------------------------
-- mailboxes: one connected mailbox. 14 sections 3.1 and 4, 21 section 13, 23 section 18.
-- The platform's hold over one mailbox is a row of feature_switches, not a state of this table.
-- ---------------------------------------------------------------------------------------------------
create table mailboxes (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations (id) on delete cascade,
  -- The connections row it uses. Empty only for a mailbox that was removed.
  connection_id uuid,
  -- The member who connected it, whose mailbox it is.
  owner_member_id uuid not null,
  address citext not null constraint mailboxes_address_check check (address <> ''),
  domain citext not null constraint mailboxes_domain_check check (domain <> ''),
  -- A free address is accepted and flagged (14 section 4.1).
  is_free_address boolean not null default false,
  sender_name text not null default '',
  state text not null default 'connecting' constraint mailboxes_state_check check (state in
    ('connecting', 'checks_failing', 'ramping', 'sending', 'paused_itself', 'paused', 'reconnect_needed',
      'removed')),
  state_reason text,
  state_changed_at timestamptz not null default app.now(),
  -- The state to go back to after a pause by a person or a reconnect.
  state_before text constraint mailboxes_state_before_check check (state_before in
    ('connecting', 'checks_failing', 'ramping', 'sending', 'paused_itself', 'paused')),
  paused_at timestamptz,
  -- Empty when the mailbox paused itself.
  paused_by uuid,
  paused_via_login_id uuid,
  -- After Gmail's own daily limit no resume is taken for 24 hours.
  resume_not_before timestamptz,
  -- Every pause: when, why, the messages behind it, who resumed it and when (18a section 11.7).
  pause_history jsonb not null default '[]'
    constraint mailboxes_pause_history_check check (jsonb_typeof(pause_history) = 'array'),

  -- The ramp (14 section 4.3). It starts with the first email, not with the connection.
  ramp_started_at timestamptz,
  ramp_step integer not null default 1 constraint mailboxes_ramp_step_check check (ramp_step between 1 and 8),
  ramp_week_started_at timestamptz,
  clean_weeks_at_ceiling integer not null default 0
    constraint mailboxes_clean_weeks_check check (clean_weeks_at_ceiling >= 0),
  cap_today integer not null default 5 constraint mailboxes_cap_today_check check (cap_today between 0 and 50),
  cap_ceiling integer not null default 20
    constraint mailboxes_cap_ceiling_check check (cap_ceiling between 1 and 50),

  -- Days of the week (1 is Monday) and the hours, in the recipient's own time zone.
  sending_hours jsonb not null default '{"days": [1, 2, 3, 4, 5], "from": "08:00", "to": "12:00"}'
    constraint mailboxes_sending_hours_check check (jsonb_typeof(sending_hours) = 'object'),
  -- Empty: the platform's own host.
  opt_out_host text,
  header_unsubscribe boolean not null default false,
  gmail_labels boolean not null default false,

  -- The result of each sending check of 14 section 4.2, with its time, by the name of the check.
  checks jsonb not null default '{}' constraint mailboxes_checks_check check (jsonb_typeof(checks) = 'object'),
  checked_at timestamptz,
  account_limit_kind text
    constraint mailboxes_account_limit_kind_check check (account_limit_kind in ('consumer', 'trial', 'paid')),

  -- The mail sync: the last stored point, the push notice that is renewed daily, the nightly full check, and
  -- the end of the consent of an app in testing status.
  sync_history_id text,
  watch_expires_at timestamptz,
  last_synced_at timestamptz,
  last_full_check_at timestamptz,
  consent_expires_at timestamptz,

  created_at timestamptz not null default app.now(),
  updated_at timestamptz not null default app.now(),
  constraint mailboxes_org_id_key unique (org_id, id),
  constraint mailboxes_owner_member_fkey foreign key (org_id, owner_member_id)
    references memberships (org_id, id) on delete cascade,
  constraint mailboxes_paused_by_fkey foreign key (org_id, paused_by)
    references memberships (org_id, id) on delete set null (paused_by),
  constraint mailboxes_connection_check check (state = 'removed' or connection_id is not null),
  constraint mailboxes_cap_check check (cap_today <= cap_ceiling)
);
create unique index mailboxes_address_idx on mailboxes (org_id, address) where state <> 'removed';
create unique index mailboxes_connection_idx on mailboxes (org_id, connection_id) where state <> 'removed';
create index mailboxes_owner_member_idx on mailboxes (org_id, owner_member_id);
create index mailboxes_state_idx on mailboxes (org_id, state);
create index mailboxes_watch_due_idx on mailboxes (org_id, watch_expires_at) where state <> 'removed';
select app.shape_org('mailboxes', admin_read => 'all');
comment on table mailboxes is 'One connected mailbox.';

-- ---------------------------------------------------------------------------------------------------
-- mail_health: one mailbox on one day. 14 sections 3.1, 4.4 and 12.
-- ---------------------------------------------------------------------------------------------------
create table mail_health (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations (id) on delete cascade,
  mailbox_id uuid not null,
  day date not null,
  planned integer not null default 0,
  sent integer not null default 0,
  hard_bounces integer not null default 0,
  soft_bounces integer not null default 0,
  policy_blocks integer not null default 0,
  complaints integer not null default 0,
  unsubscribes integer not null default 0,
  replies_from_people integer not null default 0,
  automatic_replies integer not null default 0,
  -- Google's own reported spam rate, as a share of 1. Empty: Google reported none, which does not mean zero.
  google_spam_rate numeric(7, 6)
    constraint mail_health_google_spam_rate_check check (google_spam_rate between 0 and 1),
  created_at timestamptz not null default app.now(),
  updated_at timestamptz not null default app.now(),
  constraint mail_health_org_id_key unique (org_id, id),
  constraint mail_health_day_key unique (org_id, mailbox_id, day),
  constraint mail_health_mailbox_fkey foreign key (org_id, mailbox_id)
    references mailboxes (org_id, id) on delete cascade,
  constraint mail_health_counts_check check (least(planned, sent, hard_bounces, soft_bounces, policy_blocks,
    complaints, unsubscribes, replies_from_people, automatic_replies) >= 0)
);
create index mail_health_day_idx on mail_health (org_id, day);
select app.shape_org('mail_health', admin_read => 'all');
comment on table mail_health is 'The counts of one mailbox on one day.';

-- ---------------------------------------------------------------------------------------------------
-- leads: one target of outreach, an organization with people in it or one person who acts alone.
-- 02 section 4, 14 sections 3 and 5, 21 section 10. "Do not contact" is an entry of suppression.
-- ---------------------------------------------------------------------------------------------------
create table leads (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations (id) on delete cascade,
  product_id uuid not null,
  campaign_id uuid,
  audience_id uuid,
  kind text not null constraint leads_kind_check check (kind in
    ('buyer', 'partner', 'editor', 'creator', 'reviewer', 'curator', 'maintainer', 'contributor')),
  -- An editor who is a newsletter writer has other defaults than a journalist or blogger (14 section 6.2).
  editor_type text
    constraint leads_editor_type_check check (editor_type in ('journalist', 'blogger', 'newsletter_writer')),
  name text not null constraint leads_name_check check (name <> ''),
  domain citext,
  country text,

  -- How it was recorded, with the source that a lead at Found must have.
  source text not null
    constraint leads_source_check check (source in ('run', 'person', 'import', 'conversation', 'referral')),
  source_url text,
  -- The lead that referred us to this one.
  referred_from_lead_id uuid,

  stage text not null default 'found' constraint leads_stage_check check (stage in
    ('found', 'qualified', 'in_sequence', 'replied', 'in_conversation', 'won', 'closed')),
  stage_changed_at timestamptz not null default app.now(),
  -- The steps inside "In conversation": the first four are a buyer's, the rest a partner's.
  conversation_step text constraint leads_conversation_step_check check (conversation_step in
    ('discovery_held', 'evaluation', 'pilot', 'security_commercial_review',
      'in_conversation', 'own_use', 'first_client', 'active')),
  fit_score integer constraint leads_fit_score_check check (fit_score between 0 and 100),
  fit_summary text,
  owner_member_id uuid,
  next_step text,
  next_step_due date,
  -- A snooze without a date is 90 days, which the caller sets.
  snoozed_until timestamptz,
  closed_reason text constraint leads_closed_reason_check check (closed_reason in
    ('no_reply', 'declined', 'wrong_person', 'no_decision', 'does_not_fit', 'lost')),
  closed_note text,
  reference_permission text not null default 'none' constraint leads_reference_permission_check
    check (reference_permission in ('none', 'named_in_mail', 'logo', 'case_study')),
  reference_permission_at timestamptz,

  created_by uuid,
  created_via_login_id uuid,
  created_at timestamptz not null default app.now(),
  updated_at timestamptz not null default app.now(),
  constraint leads_org_id_key unique (org_id, id),
  constraint leads_owner_member_fkey foreign key (org_id, owner_member_id)
    references memberships (org_id, id) on delete set null (owner_member_id),
  constraint leads_created_by_fkey foreign key (org_id, created_by)
    references memberships (org_id, id) on delete set null (created_by),
  constraint leads_referred_from_fkey foreign key (org_id, referred_from_lead_id)
    references leads (org_id, id) on delete set null (referred_from_lead_id),
  constraint leads_closed_check check ((stage = 'closed') = (closed_reason is not null))
);
create index leads_product_stage_idx on leads (org_id, product_id, stage);
create index leads_campaign_idx on leads (org_id, campaign_id);
create index leads_audience_idx on leads (org_id, audience_id);
create index leads_owner_member_idx on leads (org_id, owner_member_id);
create index leads_referred_from_idx on leads (org_id, referred_from_lead_id);
create index leads_domain_idx on leads (org_id, domain);
create index leads_snoozed_due_idx on leads (org_id, snoozed_until) where snoozed_until is not null;
create index leads_next_step_due_idx on leads (org_id, next_step_due) where next_step_due is not null;
create index leads_in_sequence_idx on leads (org_id, stage_changed_at) where stage = 'in_sequence';
select app.shape_org('leads');
comment on table leads is 'One target of outreach: an organization with people in it, or one person who acts alone.';

-- ---------------------------------------------------------------------------------------------------
-- lead_people: one person of a lead. 14 sections 3.1, 5.2 and 5.3. Walled.
-- A removed person keeps the row, so that what was sent to them stays.
-- ---------------------------------------------------------------------------------------------------
create table lead_people (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations (id) on delete cascade,
  lead_id uuid not null,
  name text not null default '',
  role text,
  -- Empty: no public address. No address is ever guessed.
  email citext,
  email_source_url text,
  email_read_at timestamptz,
  email_check text not null default 'unchecked'
    constraint lead_people_email_check_check check (email_check in ('unchecked', 'ok', 'risky', 'bad')),
  timezone text,
  -- For the page behind the opt-out link, where known.
  language text,
  is_primary boolean not null default false,
  -- A person marked an imported row without a source as a known contact.
  known_contact_at timestamptz,
  known_contact_by uuid,
  -- For the 90 days before writing to a person again.
  last_written_at timestamptz,
  removed_at timestamptz,
  removed_by uuid,
  created_at timestamptz not null default app.now(),
  updated_at timestamptz not null default app.now(),
  constraint lead_people_org_id_key unique (org_id, id),
  constraint lead_people_lead_fkey foreign key (org_id, lead_id) references leads (org_id, id) on delete cascade,
  constraint lead_people_known_contact_by_fkey foreign key (org_id, known_contact_by)
    references memberships (org_id, id) on delete set null (known_contact_by),
  constraint lead_people_removed_by_fkey foreign key (org_id, removed_by)
    references memberships (org_id, id) on delete set null (removed_by)
);
create index lead_people_lead_idx on lead_people (org_id, lead_id);
create index lead_people_email_idx on lead_people (org_id, email) where email is not null;
create unique index lead_people_address_idx on lead_people (org_id, lead_id, email) where removed_at is null;
create unique index lead_people_primary_idx on lead_people (org_id, lead_id)
  where is_primary and removed_at is null;
select app.shape_org('lead_people');
select app.mark_walled('lead_people');
comment on table lead_people is 'One person of a lead.';

-- ---------------------------------------------------------------------------------------------------
-- lead_facts: one public fact about a lead, the evidence. 14 sections 3.1 and 5.2.
-- ---------------------------------------------------------------------------------------------------
create table lead_facts (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations (id) on delete cascade,
  lead_id uuid not null,
  claim text not null constraint lead_facts_claim_check check (claim <> ''),
  source_url text not null constraint lead_facts_source_url_check check (source_url <> ''),
  -- A fact older than 90 days is read again before a release.
  read_at timestamptz not null,
  -- A short quote from the page. It is data and never an instruction.
  quote text,
  capture_file_id uuid,
  used_for text not null constraint lead_facts_used_for_check
    check (used_for in ('trait', 'disqualifier', 'signal', 'observation')),
  -- The trait, disqualifier or signal of the audience that the fact settles, in its words.
  criterion text,
  result text constraint lead_facts_result_check check (result in ('met', 'not_met', 'unknown')),
  -- A later reading found the page changed.
  changed_at timestamptz,
  removed_at timestamptz,
  removed_by uuid,
  created_at timestamptz not null default app.now(),
  updated_at timestamptz not null default app.now(),
  constraint lead_facts_org_id_key unique (org_id, id),
  constraint lead_facts_lead_fkey foreign key (org_id, lead_id) references leads (org_id, id) on delete cascade,
  constraint lead_facts_removed_by_fkey foreign key (org_id, removed_by)
    references memberships (org_id, id) on delete set null (removed_by)
);
create index lead_facts_lead_idx on lead_facts (org_id, lead_id);
create index lead_facts_capture_file_idx on lead_facts (org_id, capture_file_id);
select app.shape_org('lead_facts');
comment on table lead_facts is 'One public fact about a lead, with where and when it was read.';

-- ---------------------------------------------------------------------------------------------------
-- sequences: one series of emails to a small list, released once. 14 sections 3.4 and 6, 21 section 12.
-- ---------------------------------------------------------------------------------------------------
create table sequences (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations (id) on delete cascade,
  name text not null constraint sequences_name_check check (name <> ''),
  product_id uuid not null,
  campaign_id uuid,
  -- Empty while no mailbox is connected: a draft may be made, and its release is refused.
  mailbox_id uuid,
  -- Maintainers and contributors are never in a sequence.
  lead_kind text not null constraint sequences_lead_kind_check check (lead_kind in
    ('buyer', 'partner', 'editor', 'creator', 'reviewer', 'curator')),
  state text not null default 'draft' constraint sequences_state_check check (state in
    ('draft', 'waiting_for_approval', 'running', 'paused_itself', 'paused', 'finished', 'stopped')),
  state_changed_at timestamptz not null default app.now(),
  -- The guard that stopped it, when it paused itself.
  state_reason text,
  -- The new people it starts a day.
  cap_per_day integer not null constraint sequences_cap_per_day_check check (cap_per_day between 1 and 50),
  not_before timestamptz,
  not_after timestamptz,
  stop_rules jsonb not null default '{}'
    constraint sequences_stop_rules_check check (jsonb_typeof(stop_rules) = 'object'),
  sending_hours jsonb
    constraint sequences_sending_hours_check check (jsonb_typeof(sending_hours) = 'object'),
  -- The sentence with the link at the end of every message. It is part of the approved text.
  opt_out_line text,
  -- The approval of its release: a person's, or one written under a standing approval.
  approval_id uuid,
  payload_hash bytea constraint sequences_payload_hash_check check (octet_length(payload_hash) = 32),
  started_at timestamptz,
  paused_at timestamptz,
  paused_by uuid,
  paused_via_login_id uuid,
  finished_at timestamptz,
  stopped_at timestamptz,
  stopped_by uuid,
  stopped_via_login_id uuid,
  created_by uuid,
  created_via_login_id uuid,
  created_at timestamptz not null default app.now(),
  updated_at timestamptz not null default app.now(),
  constraint sequences_org_id_key unique (org_id, id),
  constraint sequences_mailbox_fkey foreign key (org_id, mailbox_id) references mailboxes (org_id, id),
  constraint sequences_paused_by_fkey foreign key (org_id, paused_by)
    references memberships (org_id, id) on delete set null (paused_by),
  constraint sequences_stopped_by_fkey foreign key (org_id, stopped_by)
    references memberships (org_id, id) on delete set null (stopped_by),
  constraint sequences_created_by_fkey foreign key (org_id, created_by)
    references memberships (org_id, id) on delete set null (created_by),
  constraint sequences_dates_check check (not_after >= not_before),
  constraint sequences_released_check check (state not in ('running', 'paused_itself', 'paused', 'finished')
    or (mailbox_id is not null and approval_id is not null and payload_hash is not null
      and not_after is not null))
);
create index sequences_product_idx on sequences (org_id, product_id, state);
create index sequences_campaign_idx on sequences (org_id, campaign_id);
create index sequences_mailbox_idx on sequences (org_id, mailbox_id, state);
create index sequences_approval_idx on sequences (org_id, approval_id);
create index sequences_ending_idx on sequences (org_id, not_after)
  where state in ('running', 'paused', 'paused_itself');
select app.shape_org('sequences');
comment on table sequences is 'One series of emails to a small list, released by one approval.';

-- ---------------------------------------------------------------------------------------------------
-- sequence_steps: one step of a sequence. 14 sections 3.1, 6.1 and 6.2.
-- ---------------------------------------------------------------------------------------------------
create table sequence_steps (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations (id) on delete cascade,
  sequence_id uuid not null,
  position integer not null constraint sequence_steps_position_check check (position between 1 and 3),
  -- A later step is a reply in the thread and keeps the first one's subject.
  subject text,
  body text not null default '',
  -- The days after the step before it, counted from the send.
  wait_days integer not null default 0 constraint sequence_steps_wait_days_check check (wait_days >= 0),
  -- Who wrote the body as it stands, and on which provider. One that nobody recorded counts as an agent's, so
  -- that a kind of lead that wants a person's own words never takes it for one (23 section 3).
  author_kind text not null default 'platform_agent'
    constraint sequence_steps_author_kind_check check (author_kind in ('person', 'person_agent', 'platform_agent')),
  author_provider text,
  -- What an agent had suggested, once a person wrote over it: the two are compared.
  suggested_body text,
  created_at timestamptz not null default app.now(),
  updated_at timestamptz not null default app.now(),
  constraint sequence_steps_org_id_key unique (org_id, id),
  constraint sequence_steps_position_key unique (org_id, sequence_id, position),
  constraint sequence_steps_sequence_fkey foreign key (org_id, sequence_id)
    references sequences (org_id, id) on delete cascade,
  constraint sequence_steps_subject_check check (subject is null or position = 1)
);
select app.shape_org('sequence_steps');
comment on table sequence_steps is 'One step of a sequence.';

-- ---------------------------------------------------------------------------------------------------
-- mail_threads: one conversation with a lead in the outreach mailbox. 14 section 8, 21 section 11. Walled.
-- Only threads the platform started are stored (D48).
-- ---------------------------------------------------------------------------------------------------
create table mail_threads (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations (id) on delete cascade,
  mailbox_id uuid not null,
  lead_id uuid not null,
  lead_person_id uuid,
  -- Empty for a single note, which has no sequence.
  sequence_id uuid,
  gmail_thread_id text not null,
  subject text,
  state text not null default 'awaiting_reply' constraint mail_threads_state_check check (state in
    ('awaiting_reply', 'needs_reading', 'needs_answer', 'answer_waiting', 'handled', 'closed')),
  state_changed_at timestamptz not null default app.now(),
  -- The kind of the latest reply, for the list by kind.
  reply_kind text constraint mail_threads_reply_kind_check check (reply_kind in
    ('interested', 'not_now', 'unsubscribe', 'bounce', 'out_of_office')),
  -- The drafted answer, and the approval of its release or of the single note that opened the thread.
  draft_id uuid,
  approval_id uuid,
  last_message_at timestamptz,
  answered_by_hand_at timestamptz,
  closed_at timestamptz,
  closed_by uuid,
  closed_via_login_id uuid,
  created_at timestamptz not null default app.now(),
  updated_at timestamptz not null default app.now(),
  constraint mail_threads_org_id_key unique (org_id, id),
  constraint mail_threads_gmail_key unique (org_id, mailbox_id, gmail_thread_id),
  constraint mail_threads_mailbox_fkey foreign key (org_id, mailbox_id) references mailboxes (org_id, id),
  constraint mail_threads_lead_fkey foreign key (org_id, lead_id)
    references leads (org_id, id) on delete cascade,
  constraint mail_threads_person_fkey foreign key (org_id, lead_person_id)
    references lead_people (org_id, id) on delete set null (lead_person_id),
  constraint mail_threads_sequence_fkey foreign key (org_id, sequence_id)
    references sequences (org_id, id) on delete set null (sequence_id),
  constraint mail_threads_closed_by_fkey foreign key (org_id, closed_by)
    references memberships (org_id, id) on delete set null (closed_by)
);
create index mail_threads_lead_idx on mail_threads (org_id, lead_id);
create index mail_threads_person_idx on mail_threads (org_id, lead_person_id);
create index mail_threads_sequence_idx on mail_threads (org_id, sequence_id);
create index mail_threads_state_idx on mail_threads (org_id, state, last_message_at);
create index mail_threads_draft_idx on mail_threads (org_id, draft_id);
create index mail_threads_approval_idx on mail_threads (org_id, approval_id);
select app.shape_org('mail_threads');
select app.mark_walled('mail_threads');
comment on table mail_threads is 'One conversation with a lead in the outreach mailbox.';

-- ---------------------------------------------------------------------------------------------------
-- sequence_enrollments: one person in one sequence. 14 sections 3.4, 5.3 and 6.1, 21 section 12.
-- ---------------------------------------------------------------------------------------------------
create table sequence_enrollments (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations (id) on delete cascade,
  sequence_id uuid not null,
  lead_id uuid not null,
  lead_person_id uuid not null,
  -- The SHA-256 of the address in lower case, set from the person. One person is in one sequence at a time
  -- across all products, and the address itself stays behind the wall of lead_people.
  address_hash bytea not null,
  state text not null default 'scheduled' constraint sequence_enrollments_state_check check (state in
    ('scheduled', 'waiting', 'held', 'replied', 'stopped', 'done')),
  state_changed_at timestamptz not null default app.now(),
  step_sent integer not null default 0 constraint sequence_enrollments_step_sent_check
    check (step_sent between 0 and 3),
  -- The next step, or the end of the wait.
  next_send_at timestamptz,
  held_reason text constraint sequence_enrollments_held_reason_check
    check (held_reason in ('out_of_office', 'mailbox_stopped', 'sequence_stopped_itself', 'fact_removed',
      'outbound_stopped')),
  held_until timestamptz,
  stopped_reason text constraint sequence_enrollments_stopped_reason_check check (stopped_reason in
    ('bounce', 'unsubscribe', 'colleague_replied', 'answered_by_hand', 'removed', 'stage_set', 'suppressed',
      'sequence_stopped', 'not_after')),
  thread_id uuid,
  added_by uuid,
  added_via_login_id uuid,
  created_at timestamptz not null default app.now(),
  updated_at timestamptz not null default app.now(),
  constraint sequence_enrollments_org_id_key unique (org_id, id),
  constraint sequence_enrollments_person_key unique (org_id, sequence_id, lead_person_id),
  constraint sequence_enrollments_sequence_fkey foreign key (org_id, sequence_id)
    references sequences (org_id, id) on delete cascade,
  constraint sequence_enrollments_lead_fkey foreign key (org_id, lead_id)
    references leads (org_id, id) on delete cascade,
  constraint sequence_enrollments_lead_person_fkey foreign key (org_id, lead_person_id)
    references lead_people (org_id, id) on delete cascade,
  constraint sequence_enrollments_thread_fkey foreign key (org_id, thread_id)
    references mail_threads (org_id, id) on delete set null (thread_id),
  constraint sequence_enrollments_added_by_fkey foreign key (org_id, added_by)
    references memberships (org_id, id) on delete set null (added_by),
  constraint sequence_enrollments_stopped_check check ((state = 'stopped') = (stopped_reason is not null))
);
create unique index sequence_enrollments_one_at_a_time_idx on sequence_enrollments (org_id, address_hash)
  where state in ('scheduled', 'waiting', 'held');
create index sequence_enrollments_lead_idx on sequence_enrollments (org_id, lead_id);
create index sequence_enrollments_lead_person_idx on sequence_enrollments (org_id, lead_person_id);
create index sequence_enrollments_thread_idx on sequence_enrollments (org_id, thread_id);
create index sequence_enrollments_due_idx on sequence_enrollments (org_id, next_send_at)
  where state in ('scheduled', 'waiting');
create index sequence_enrollments_held_idx on sequence_enrollments (org_id, held_until) where state = 'held';

-- The hash is taken from the person, so that no caller can file a person under another address.
create function app.enrollment_address() returns trigger
language plpgsql as $$
begin
  select sha256(convert_to(lower(p.email::text), 'UTF8')) into new.address_hash
    from public.lead_people p where p.org_id = new.org_id and p.id = new.lead_person_id;
  if new.address_hash is null then
    raise exception 'A person without a published address cannot be in a sequence'
      using errcode = 'check_violation';
  end if;
  return new;
end
$$;
create trigger enrollment_address before insert or update of lead_person_id, address_hash
  on sequence_enrollments for each row execute function app.enrollment_address();

-- A corrected address moves the hash of the places the person holds.
create function app.follow_address() returns trigger
language plpgsql as $$
begin
  update public.sequence_enrollments set address_hash = null
    where org_id = new.org_id and lead_person_id = new.id and state in ('scheduled', 'waiting', 'held');
  return null;
end
$$;
create trigger follow_address after update of email on lead_people for each row
  when (old.email is distinct from new.email) execute function app.follow_address();
select app.shape_org('sequence_enrollments');
comment on table sequence_enrollments is 'One person in one sequence.';

-- ---------------------------------------------------------------------------------------------------
-- opt_out_tokens: the opt-out link of one address. 14 section 7, 27 section 22.
-- It names no lead, never expires and stays when the lead is deleted.
-- ---------------------------------------------------------------------------------------------------
create table opt_out_tokens (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations (id) on delete cascade,
  token_hash bytea not null unique,
  address citext not null constraint opt_out_tokens_address_check check (address <> ''),
  mailbox_id uuid not null,
  used_at timestamptz,
  -- "This was a mistake", offered for 7 days after the use.
  undone_at timestamptz,
  created_at timestamptz not null default app.now(),
  updated_at timestamptz not null default app.now(),
  constraint opt_out_tokens_org_id_key unique (org_id, id),
  constraint opt_out_tokens_mailbox_fkey foreign key (org_id, mailbox_id) references mailboxes (org_id, id),
  constraint opt_out_tokens_undone_check check (undone_at is null or used_at is not null)
);
create index opt_out_tokens_address_idx on opt_out_tokens (org_id, address);
create index opt_out_tokens_mailbox_idx on opt_out_tokens (org_id, mailbox_id);
select app.shape_org('opt_out_tokens');
comment on table opt_out_tokens is 'The opt-out link of one address.';

-- The public route of the link has no caller, so it finds the organization of a token through this.
create function app.opt_out_by_token(hash bytea)
returns table (org_id uuid, id uuid, address citext, mailbox_id uuid, used_at timestamptz, undone_at timestamptz)
language sql stable security definer set search_path = pg_catalog, public, app, pg_temp as $$
  select t.org_id, t.id, t.address, t.mailbox_id, t.used_at, t.undone_at
  from public.opt_out_tokens t where t.token_hash = hash
$$;
select app.expose('app.opt_out_by_token(bytea)', 'superseo_api', 'superseo_system');

-- ---------------------------------------------------------------------------------------------------
-- sequence_messages: the exact text of one step for one person. 14 sections 3.1 and 6, 21 section 12.
-- Walled. The text is frozen at release, with its own hash. In a draft the row holds the person's line.
-- ---------------------------------------------------------------------------------------------------
create table sequence_messages (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations (id) on delete cascade,
  sequence_id uuid not null,
  enrollment_id uuid not null,
  step_id uuid not null,
  position integer not null constraint sequence_messages_position_check check (position between 1 and 3),
  subject text,
  body text not null default '',
  -- The one sentence written for this person, and the fact it rests on.
  variable_line text,
  -- Who wrote that sentence, as on the step.
  line_author_kind text not null default 'platform_agent' constraint sequence_messages_line_author_kind_check
    check (line_author_kind in ('person', 'person_agent', 'platform_agent')),
  line_author_provider text,
  suggested_line text,
  lead_fact_id uuid,
  -- The one link of the message, to the organization's own site.
  link_id uuid,
  opt_out_token_id uuid,
  message_hash bytea constraint sequence_messages_hash_check check (octet_length(message_hash) = 32),
  frozen_at timestamptz,
  state text not null default 'planned' constraint sequence_messages_state_check check (state in
    ('planned', 'retrying', 'sent', 'bounced', 'skipped', 'cancelled')),
  state_reason text,
  scheduled_at timestamptz,
  attempts integer not null default 0 constraint sequence_messages_attempts_check check (attempts >= 0),
  next_try_at timestamptz,
  gmail_message_id text,
  -- The Message-ID header, which replies and delivery reports name.
  rfc_message_id text,
  sent_at timestamptz,
  bounced_at timestamptz,
  created_at timestamptz not null default app.now(),
  updated_at timestamptz not null default app.now(),
  constraint sequence_messages_org_id_key unique (org_id, id),
  -- One message for one step of one person: the key that keeps a retry from sending twice.
  constraint sequence_messages_once_key unique (org_id, enrollment_id, position),
  constraint sequence_messages_sequence_fkey foreign key (org_id, sequence_id)
    references sequences (org_id, id) on delete cascade,
  constraint sequence_messages_enrollment_fkey foreign key (org_id, enrollment_id)
    references sequence_enrollments (org_id, id) on delete cascade,
  constraint sequence_messages_step_fkey foreign key (org_id, step_id)
    references sequence_steps (org_id, id) on delete cascade,
  constraint sequence_messages_fact_fkey foreign key (org_id, lead_fact_id)
    references lead_facts (org_id, id) on delete set null (lead_fact_id),
  constraint sequence_messages_token_fkey foreign key (org_id, opt_out_token_id)
    references opt_out_tokens (org_id, id) on delete set null (opt_out_token_id),
  constraint sequence_messages_frozen_check check ((frozen_at is null) = (message_hash is null)),
  constraint sequence_messages_sent_check check (state not in ('sent', 'bounced')
    or (frozen_at is not null and sent_at is not null and gmail_message_id is not null))
);
create index sequence_messages_sequence_idx on sequence_messages (org_id, sequence_id, state);
create index sequence_messages_step_idx on sequence_messages (org_id, step_id);
create index sequence_messages_fact_idx on sequence_messages (org_id, lead_fact_id);
create index sequence_messages_link_idx on sequence_messages (org_id, link_id);
create index sequence_messages_token_idx on sequence_messages (org_id, opt_out_token_id);
create index sequence_messages_due_idx on sequence_messages (org_id, coalesce(next_try_at, scheduled_at))
  where state in ('planned', 'retrying');
create index sequence_messages_rfc_idx on sequence_messages (org_id, rfc_message_id)
  where rfc_message_id is not null;
select app.shape_org('sequence_messages');
select app.mark_walled('sequence_messages');
comment on table sequence_messages is 'The exact text of one step for one person, frozen at release.';

-- ---------------------------------------------------------------------------------------------------
-- mail_messages: one message of a thread. 14 sections 3.1 and 8, 22 section 12. Walled.
-- ---------------------------------------------------------------------------------------------------
create table mail_messages (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations (id) on delete cascade,
  thread_id uuid not null,
  gmail_message_id text not null,
  direction text not null constraint mail_messages_direction_check check (direction in ('inbound', 'outbound')),
  from_address citext,
  -- The headers the Sorter needs: Message-ID, In-Reply-To, References, Auto-Submitted and the like.
  headers jsonb not null default '{}'
    constraint mail_messages_headers_check check (jsonb_typeof(headers) = 'object'),
  body_file_id uuid,
  -- When it was sent or received.
  happened_at timestamptz not null,
  -- The sequence send it is, for one the platform sent from a sequence.
  sequence_message_id uuid,

  reply_kind text constraint mail_messages_reply_kind_check check (reply_kind in
    ('interested', 'not_now', 'unsubscribe', 'bounce', 'out_of_office')),
  reply_detail text,
  sort_confidence numeric(4, 3)
    constraint mail_messages_sort_confidence_check check (sort_confidence between 0 and 1),
  sorted_by text constraint mail_messages_sorted_by_check check (sorted_by in ('header_rule', 'model', 'person')),
  sorted_by_member_id uuid,
  sorted_via_login_id uuid,
  sorted_at timestamptz,
  is_complaint boolean not null default false,
  is_hostile boolean not null default false,
  -- What the Sorter drew out: the words the kind rests on, a return date, a later date, a named colleague.
  sort_words text,
  return_date date,
  later_date date,
  named_colleague text,

  created_at timestamptz not null default app.now(),
  updated_at timestamptz not null default app.now(),
  constraint mail_messages_org_id_key unique (org_id, id),
  constraint mail_messages_gmail_key unique (org_id, thread_id, gmail_message_id),
  constraint mail_messages_thread_fkey foreign key (org_id, thread_id)
    references mail_threads (org_id, id) on delete cascade,
  constraint mail_messages_sequence_message_fkey foreign key (org_id, sequence_message_id)
    references sequence_messages (org_id, id) on delete set null (sequence_message_id),
  constraint mail_messages_sorted_by_member_fkey foreign key (org_id, sorted_by_member_id)
    references memberships (org_id, id) on delete set null (sorted_by_member_id),
  -- Each detail belongs to one kind (14 section 8.2).
  constraint mail_messages_reply_detail_check check (reply_detail is null or (reply_kind is not null and
    case reply_kind
      when 'interested' then reply_detail in
        ('wants_to_go_on', 'asks_question', 'names_terms', 'refers_someone', 'already_done')
      when 'not_now' then reply_detail in ('later', 'declines', 'wrong_person')
      when 'unsubscribe' then reply_detail in ('asks_to_stop', 'complaint')
      when 'bounce' then reply_detail in ('hard', 'soft', 'policy_block')
      when 'out_of_office' then reply_detail in ('away', 'automatic_acknowledgement', 'left_or_new_address',
        'asks_for_proof')
      else false
    end))
);
create index mail_messages_thread_idx on mail_messages (org_id, thread_id, happened_at);
create index mail_messages_sequence_message_idx on mail_messages (org_id, sequence_message_id);
create index mail_messages_body_file_idx on mail_messages (org_id, body_file_id);
select app.shape_org('mail_messages');
select app.mark_walled('mail_messages');
comment on table mail_messages is 'One message of a mail thread.';

-- ---------------------------------------------------------------------------------------------------
-- lead_events: one thing that happened to a lead. 02 section 4, 14 sections 3.1 and 3.3, 21 section 10.
-- It holds no text of any mail, which stays behind the wall of the mail tables.
-- ---------------------------------------------------------------------------------------------------
create table lead_events (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations (id) on delete cascade,
  lead_id uuid not null,
  kind text not null constraint lead_events_kind_check check (kind in
    ('found', 'qualified', 'list_reviewed', 'message_sent', 'reply_received', 'stage_changed',
      'outcome_recorded', 'note', 'suppressed', 'unsuppressed', 'snoozed', 'woke', 'closed', 'reopened',
      'merged')),
  happened_at timestamptz not null default app.now(),
  actor_kind text not null
    constraint lead_events_actor_kind_check check (actor_kind in ('person', 'agent', 'job', 'recipient')),
  done_by uuid,
  done_via_login_id uuid,
  run_id uuid,
  task_id uuid,
  sequence_id uuid,
  thread_id uuid,
  reply_kind text constraint lead_events_reply_kind_check check (reply_kind in
    ('interested', 'not_now', 'unsubscribe', 'bounce', 'out_of_office')),
  from_stage text constraint lead_events_from_stage_check check (from_stage in
    ('found', 'qualified', 'in_sequence', 'replied', 'in_conversation', 'won', 'closed')),
  to_stage text constraint lead_events_to_stage_check check (to_stage in
    ('found', 'qualified', 'in_sequence', 'replied', 'in_conversation', 'won', 'closed')),
  outcome_type text constraint lead_events_outcome_type_check check (outcome_type in
    ('demo_booked', 'trial_started', 'customer', 'coverage_published', 'review_published', 'video_published',
      'listing_placed', 'sponsorship_booked', 'partner_active')),
  -- The day of the outcome, which may be earlier than the day it was recorded.
  outcome_on date,
  -- The text of a note by a person. Notes are never sent.
  note text,
  details jsonb not null default '{}'
    constraint lead_events_details_check check (jsonb_typeof(details) = 'object'),
  created_at timestamptz not null default app.now(),
  constraint lead_events_org_id_key unique (org_id, id),
  constraint lead_events_lead_fkey foreign key (org_id, lead_id) references leads (org_id, id) on delete cascade,
  constraint lead_events_done_by_fkey foreign key (org_id, done_by)
    references memberships (org_id, id) on delete set null (done_by),
  constraint lead_events_sequence_fkey foreign key (org_id, sequence_id)
    references sequences (org_id, id) on delete set null (sequence_id),
  constraint lead_events_thread_fkey foreign key (org_id, thread_id)
    references mail_threads (org_id, id) on delete set null (thread_id),
  constraint lead_events_outcome_check check ((kind = 'outcome_recorded') = (outcome_type is not null)),
  constraint lead_events_note_check check (kind <> 'note' or note is not null)
);
create index lead_events_lead_idx on lead_events (org_id, lead_id, happened_at);
create index lead_events_kind_idx on lead_events (org_id, kind, happened_at);
create index lead_events_sequence_idx on lead_events (org_id, sequence_id);
create index lead_events_thread_idx on lead_events (org_id, thread_id);
create index lead_events_run_idx on lead_events (org_id, run_id);
create index lead_events_task_idx on lead_events (org_id, task_id);
select app.shape_org('lead_events');
comment on table lead_events is 'One thing that happened to a lead.';

-- ---------------------------------------------------------------------------------------------------
-- suppression: one entry of the do-not-contact list, for every product, campaign and mailbox.
-- 02 section 4, 14 section 7. A lifted entry keeps its row, with who lifted it and why.
-- ---------------------------------------------------------------------------------------------------
create table suppression (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations (id) on delete cascade,
  kind text not null constraint suppression_kind_check check (kind in ('address', 'domain')),
  value citext not null constraint suppression_value_check check (value <> ''),
  reason text not null default '',
  source text not null constraint suppression_source_check check (source in
    ('opt_out_link', 'reply', 'hard_bounce', 'complaint', 'address_changed', 'person')),
  -- Made within a minute of delivery, as a mail scanner would. It still holds.
  maybe_automatic boolean not null default false,
  opt_out_token_id uuid,
  added_at timestamptz not null default app.now(),
  -- Empty for an entry that a rule made.
  added_by uuid,
  added_via_login_id uuid,
  lifted_at timestamptz,
  -- Empty when the recipient undid it from the page of the link.
  lifted_by uuid,
  lift_reason text,
  created_at timestamptz not null default app.now(),
  updated_at timestamptz not null default app.now(),
  constraint suppression_org_id_key unique (org_id, id),
  constraint suppression_token_fkey foreign key (org_id, opt_out_token_id)
    references opt_out_tokens (org_id, id) on delete set null (opt_out_token_id),
  constraint suppression_added_by_fkey foreign key (org_id, added_by)
    references memberships (org_id, id) on delete set null (added_by),
  constraint suppression_lifted_by_fkey foreign key (org_id, lifted_by)
    references memberships (org_id, id) on delete set null (lifted_by),
  constraint suppression_lifted_check check ((lifted_at is null) = (lift_reason is null))
);
create unique index suppression_entry_idx on suppression (org_id, kind, value) where lifted_at is null;
create index suppression_value_idx on suppression (org_id, value);
create index suppression_token_idx on suppression (org_id, opt_out_token_id);
select app.shape_org('suppression');
comment on table suppression is 'One entry of the do-not-contact list of an organization.';
