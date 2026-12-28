-- Wave 4 parity fixes:
--   - runner security event kinds in security_events_kind_check (24 section 13)
--   - review_reply restricted to route = 'api' in standing_approvals_kind_route_check (21 section 8)
--   - nullable search_rows.clicks for generative_ai rows where GSC omits clicks (09 section 4)
--   - browser_sessions.is_false_completion for challenge/completion quality tracking (04 section 7)

alter table security_events
  drop constraint security_events_kind_check,
  add constraint security_events_kind_check
    check (kind in ('refresh_token_reuse', 'approval_hash_mismatch', 'policy_refusal', 'runner_pass_refused',
      'possible_injection', 'standing_release_invalid', 'failed_sign_ins', 'runner_new_address',
      'admin_name_public', 'secret_in_log',
      'runner_two_connections', 'runner_key_changed', 'runner_release_refused'));

alter table standing_approvals
  drop constraint standing_approvals_kind_route_check,
  add constraint standing_approvals_kind_route_check
    check (case when kind in ('post_api', 'reply_api', 'review_reply', 'email_first', 'email_answer') then route = 'api'
      when kind in ('browser_post', 'directory_form') then route = 'browser' else true end);

alter table search_rows
  alter column clicks drop not null,
  alter column clicks drop default;

alter table browser_sessions
  add column is_false_completion boolean not null default false;

alter table knowledge_items
  add column not_for text[] not null default '{}';

alter table connections
  add column grant_ends_at timestamptz;

alter table prompt_sets
  add column created_by_agent boolean not null default false;

alter table sequences
  add column created_by_agent boolean not null default false;

-- Keep failed_reason and provider_message_id filled once, matching the comment in 0010_tenancy.sql.
create or replace function app.mark_delivery(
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
      failed_reason = coalesce(d.failed_reason, why_failed),
      provider_message_id = coalesce(d.provider_message_id, message_id)
    where d.org_id = app.org_id() and d.id = delivery_id and d.due_at = delivery_due_at
    returning 1
  )
  select exists (select from marked)
$$;
select app.expose('app.mark_delivery(uuid, timestamptz, timestamptz, timestamptz, text, text)', 'superseo_api');
