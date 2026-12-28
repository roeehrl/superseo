-- The admin app's records: who approved an agent login, and what a "View as" session left with the customer.
-- Chapter 18b sections 5.4 and 5.5, chapter 24 sections 12 and 13.

-- audit.list shows the platform's own changes. A sign-in names no organization in either app, and a person of the
-- team can sign in to the main app too, where they are an ordinary member or nobody (24 section 3). So a row says
-- in which app it was written, in the words of sessions.app. Every transaction names its app, and the default takes
-- it from there. What sets no caller is no program of ours, and counts as nothing of the platform.
alter table audit_log add column app text not null default 'app'
  constraint audit_log_app_check check (app in ('app', 'admin'));
alter table audit_log alter column app set default coalesce(app.app(), 'app');

-- audit.list of one organization. A call that was refused, failed or waits for its confirm is a row of no
-- organization, which names the one it was about. The admin app sees only rows of the organization that a call names,
-- so these would be missing from the list that is cut to it.
create function app.audit_rows_about_org() returns setof audit_log
language sql stable security definer set search_path = pg_catalog, public, app, pg_temp as $$
  select * from audit_log a
  where app.is_admin_app() and a.org_id is null and a.about_org_id = app.org_id()
$$;
select app.expose('app.audit_rows_about_org()', 'superseo_admin');

-- audit.login_list, audit.call_list and support.view_as_list: the names behind the ids of a page, and nothing
-- else of the people. A person's own row is theirs alone, and the lists go over every organization.
create function app.names_of_people(identity_ids uuid[])
returns table (identity_id uuid, name text)
language sql stable security definer set search_path = pg_catalog, public, app, pg_temp as $$
  select i.id, coalesce(nullif(i.name, ''), i.email::text)
  from identities i
  where app.is_admin_app() and i.id = any (identity_ids)
$$;
select app.expose('app.names_of_people(uuid[])', 'superseo_admin');

-- support.view_as_list: of the customers' access logs, the rows that these sessions wrote themselves. The admin
-- app reads the rest of an access log for one named organization at a time only.
create function app.view_as_traces(session_ids uuid[])
returns table (session_id uuid, screens jsonb, row_id uuid, row_at timestamptz, row_name text, row_reason text)
language sql stable security definer set search_path = pg_catalog, public, app, pg_temp as $$
  with traces as (
    select l.support_session_id, l.support_step, l.subject, l.id, l.at, l.person_name, l.reason
    from access_log l
    where app.is_admin_app() and l.kind = 'support_session' and l.support_session_id = any (session_ids)
  )
  select s.id,
    coalesce((select jsonb_agg(jsonb_build_object('screen', o.subject, 'at', o.at) order by o.at, o.id)
      from traces o where o.support_session_id = s.id and o.support_step = 'screen_opened'), '[]'),
    f.id, f.at, f.person_name, f.reason
  from unnest(session_ids) as s (id)
  left join lateral (
    select t.id, t.at, t.person_name, t.reason from traces t
    where t.support_session_id = s.id and t.support_step = 'started' order by t.at limit 1
  ) f on true
  where app.is_admin_app()
$$;
select app.expose('app.view_as_traces(uuid[])', 'superseo_admin');
