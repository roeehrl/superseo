-- The people of an organization, the platform's own team, and the organizations as the platform sees them.
-- Chapter 18b section 5.2, chapter 20 section 4, chapter 24 sections 4, 7 and 12.

-- A person who was removed from the platform's team can be invited again: `removed` is an end state (27 section
-- 18), so they get a new row for the same address. An identity still has one row at most, which staff.invite
-- moves from the old row to the new one, so that what they did before keeps their name.
alter table platform_staff drop constraint platform_staff_email_key;
create unique index platform_staff_email_idx on platform_staff (email) where state <> 'removed';

-- staff.invite: the rows of the team that stand for this address, by the address they were invited with or the
-- one they sign in with today. One that is still on the team comes first.
create function app.staff_by_address(address citext)
returns table (id uuid, identity_id uuid, state text)
language sql stable security definer set search_path = pg_catalog, public, app, pg_temp as $$
  select s.id, s.identity_id, s.state
  from platform_staff s left join identities i on i.id = s.identity_id
  where app.is_admin_app() and (s.email = address or i.email = address)
  order by s.state = 'removed', i.email is not distinct from address desc, s.removed_at desc nulls last, s.id
$$;
select app.expose('app.staff_by_address(citext)', 'superseo_admin');

-- member.list: how each person of the organization signs in, and when they last used it. A person is in other
-- organizations too: only a session that looks at this one counts, so nothing is said of the others.
create function app.sign_ins_of_org()
returns table (identity_id uuid, signs_in_with text, last_active_at timestamptz)
language sql stable security definer set search_path = pg_catalog, public, app, pg_temp as $$
  select i.id,
    coalesce(
      (select s.signed_in_with from sessions s where s.identity_id = i.id and s.app = 'app'
        order by s.signed_in_at desc, s.id limit 1),
      case when i.google_sub is not null then 'google' else 'email_link' end),
    (select max(s.last_used_at) from sessions s
      where s.identity_id = i.id and s.app = 'app' and s.current_org_id = m.org_id)
  from memberships m join identities i on i.id = m.identity_id
  where m.org_id = app.org_id()
$$;
select app.expose('app.sign_ins_of_org()', 'superseo_api');

-- customer.list: counts of several organizations at once. The admin app reads these tables for one named
-- organization at a time only. Numbers alone, and never a name or a text.
create function app.customer_counts(org_ids uuid[])
returns table (
  org_id uuid, products integer, runs_today integer, items_waiting integer, connections_failing integer,
  open_invitations integer, owner_invitations integer, day_budget_micros bigint
)
language sql stable security definer set search_path = pg_catalog, public, app, pg_temp as $$
  select o.id,
    (select count(*) from products p where p.org_id = o.id and p.state <> 'archived')::integer,
    (select count(*) from runs r where r.org_id = o.id
      and r.created_at >= date_trunc('day', app.now() at time zone o.time_zone) at time zone o.time_zone)::integer,
    (select count(*) from approvals a where a.org_id = o.id and a.state = 'pending'
      and (a.expires_at is null or a.expires_at > app.now()))::integer,
    (select count(*) from connections c where c.org_id = o.id and c.state in ('degraded', 'lost'))::integer,
    (select count(*) from invitations v where v.org_id = o.id and v.state = 'open'
      and v.expires_at > app.now())::integer,
    -- Nobody of the organization invited them: customer.invite did.
    (select count(*) from invitations v where v.org_id = o.id and v.state = 'open' and v.role = 'owner'
      and v.invited_by is null and v.expires_at > app.now())::integer,
    (select b.amount_micros from budgets b
      where b.org_id = o.id and b.subject = 'organization' and b.period = 'day')
  from organizations o where app.is_admin_app() and o.id = any (org_ids)
$$;
select app.expose('app.customer_counts(uuid[])', 'superseo_admin');

-- customer.get: how much there is behind the walls of the organization that the call names. The admin app has no
-- way to these rows (24 section 3), and gets a number for each kind.
create function app.customer_walled_counts()
returns table (
  mail_threads integer, mail_messages integer, repositories integer, chats integer, chat_messages integer,
  browser_profiles integer, browser_profiles_signed_out integer, recordings integer, vault_entries integer
)
language sql stable security definer set search_path = pg_catalog, public, app, pg_temp as $$
  select
    (select count(*) from mail_threads t where t.org_id = app.org_id())::integer,
    (select count(*) from mail_messages t where t.org_id = app.org_id())::integer,
    (select count(*) from product_sources t where t.org_id = app.org_id() and t.kind = 'repository')::integer,
    (select count(*) from chat_threads t where t.org_id = app.org_id())::integer,
    (select count(*) from chat_messages t where t.org_id = app.org_id())::integer,
    (select count(*) from browser_profiles t where t.org_id = app.org_id())::integer,
    (select count(*) from browser_profiles t where t.org_id = app.org_id() and t.state = 'needs_sign_in')::integer,
    (select count(*) from recordings t where t.org_id = app.org_id() and t.state = 'stored')::integer,
    (select count(*) from vault_entries t where t.org_id = app.org_id())::integer
  where app.is_admin_app() and app.org_id() is not null
$$;
select app.expose('app.customer_walled_counts()', 'superseo_admin');

-- customer.invite: a new organization while nobody is in it, with the open invitation of its first owner. The
-- other way is app.create_organization, where a person becomes the owner of what they make. The settings start
-- with the ceiling of the platform for this plan (05 section 4), and the Orchestrator is the one agent that
-- belongs to the organization (22 section 1). It gets a copy of the terms and the limits of the plan, as
-- app.assign_plan gives them to the organization that a call names: this call names none. `limit_keys` empty: no
-- plan was chosen, and the organization reads those of the plan itself. The first line of the customer's own
-- access log says who opened it (24 section 12).
create function app.open_organization(
  new_org_id uuid, new_name text, new_time_zone text, new_language text, on_plan text, limit_keys text[],
  new_invitation_id uuid, owner_email citext, new_token_hash bytea, until timestamptz,
  by_login_id uuid, by_name text, by_client text
) returns void
language plpgsql security definer set search_path = pg_catalog, public, app, pg_temp as $$
begin
  if not app.is_admin_app() or app.identity_id() is null or app.caller_kind() not in ('person', 'person_agent') then
    raise exception 'Only a person of the platform opens an organization' using errcode = 'insufficient_privilege';
  end if;
  insert into organizations (id, name, time_zone, default_language, plan)
  values (new_org_id, new_name, new_time_zone, new_language, on_plan);
  if cardinality(limit_keys) > 0 then
    update organizations set plan_terms = (
      select jsonb_build_object('name', s.value -> 'name', 'price', s.value -> 'price',
        'payment_ref', s.value -> 'payment_ref')
      from platform_settings s where s.key = 'plan.' || on_plan
    ) where id = new_org_id;
    insert into plan_limits (source, plan, org_id, key, value, set_by)
    select 'assigned', on_plan, new_org_id, k.key, p.value, app.identity_id()
    from unnest(limit_keys) as k (key)
    left join plan_limits p on p.source = 'plan' and p.plan = on_plan and p.key = k.key;
  end if;
  insert into org_settings (org_id, level_ceiling)
  values (new_org_id, coalesce(
    (select coalesce(s.value ->> on_plan, s.value ->> 'default') from platform_settings s
     where s.key = 'level.default'),
    'summaries'));
  insert into agents (org_id, kind, agent_type) values (new_org_id, 'orchestrator', 'orchestrator');
  insert into invitations (id, org_id, email, role, token_hash, sent_at, expires_at)
  values (new_invitation_id, new_org_id, owner_email, 'owner', new_token_hash, app.now(), until);
  insert into access_log (org_id, kind, operation, record_kind, record_id, subject, caller_kind, identity_id,
    login_id, person_name, client_name)
  values (new_org_id, 'admin_operation', 'customer.invite', 'organization', new_org_id, new_name,
    app.caller_kind(), app.identity_id(), by_login_id, by_name, by_client);
end
$$;
select app.expose(
  'app.open_organization(uuid, text, text, text, text, text[], uuid, citext, bytea, timestamptz, uuid, text, text)',
  'superseo_admin');

-- The removed row that lost its identity to a newer one still says whose it was.
alter table platform_staff add column former_identity_id uuid references identities (id);
alter table platform_staff add constraint platform_staff_former_check
  check (former_identity_id is null or (state = 'removed' and identity_id is null));

-- staff.role_set and staff.remove: the owners who can act. A disabled account signs in nowhere (24 section 4), and
-- the admin app reads no identity but the caller's own.
create function app.acting_staff_owners() returns setof uuid
language sql stable security definer set search_path = pg_catalog, public, app, pg_temp as $$
  select s.id from platform_staff s join identities i on i.id = s.identity_id
  where app.is_admin_app() and s.role = 'owner' and s.state = 'active' and i.state = 'active'
$$;
select app.expose('app.acting_staff_owners()', 'superseo_admin');

-- member.remove: with the sessions go the devices that nobody is signed in on any more. A phone that was left must
-- not go on showing notices.
create or replace function app.end_sessions_of_member(removed_membership_id uuid) returns void
language sql security definer set search_path = pg_catalog, public, app, pg_temp as $$
  delete from sessions s using memberships m
  where m.id = removed_membership_id and m.org_id = app.org_id() and m.state = 'removed'
    and s.identity_id = m.identity_id and s.app = 'app';
  delete from devices d using memberships m
  where m.id = removed_membership_id and m.org_id = app.org_id() and m.state = 'removed'
    and d.identity_id = m.identity_id and not exists (select from sessions s where s.device_id = d.id)
$$;

-- staff.remove: with the admin sessions ends the "View as" session that is open in one of them, and the customer's
-- access log says when (24 section 12). One whose time was over before ended then, as the sweep would write it.
create or replace function app.end_sessions_of_staff(removed_staff_id uuid) returns void
language sql security definer set search_path = pg_catalog, public, app, pg_temp as $$
  with ended as (
    update support_sessions v set ended_at = least(v.ends_at, app.now()),
      how_ended = case when v.ends_at <= app.now() then 'ran_out' else 'by_hand' end,
      ended_by = case when v.ends_at <= app.now() then null else app.identity_id() end
    from platform_staff p
    where p.id = removed_staff_id and p.state = 'removed' and v.identity_id = p.identity_id and v.ended_at is null
    returning v.*
  )
  insert into access_log (org_id, kind, caller_kind, identity_id, person_name, support_session_id, support_step,
    reason, duration_seconds)
  select e.org_id, 'support_session', app.caller_kind(), app.identity_id(),
    coalesce((select coalesce(nullif(i.name, ''), i.email::text) from identities i where i.id = app.identity_id()), ''),
    e.id, 'ended', e.reason, extract(epoch from e.ended_at - e.started_at)::integer
  from ended e where e.org_id is not null;
  delete from sessions s using platform_staff p
  where p.id = removed_staff_id and p.state = 'removed' and s.identity_id = p.identity_id and s.app = 'admin'
$$;

-- approval.get: the call names a request and no organization, and the customer finds the read in their access log all
-- the same (20 section 4, D48). Nothing is written where the organization was deleted.
create function app.log_request_read(read_approval_id uuid, by_login_id uuid, by_name text, by_client text)
returns void
language sql security definer set search_path = pg_catalog, public, app, pg_temp as $$
  insert into access_log (org_id, kind, operation, record_kind, record_id, caller_kind, identity_id, login_id,
    person_name, client_name)
  select a.org_id, 'admin_operation', 'approval.get', 'platform_approval', a.id, app.caller_kind(),
    app.identity_id(), by_login_id, by_name, by_client
  from platform_approvals a
  where app.is_admin_app() and a.id = read_approval_id and a.org_id is not null
$$;
select app.expose('app.log_request_read(uuid, uuid, text, text)', 'superseo_admin');
