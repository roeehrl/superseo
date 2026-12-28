-- The admin screen of the connectors: how many customers use the platform's app at a provider. Chapter 18b
-- section 5.7 and the mockup AdminConnectors.

-- connector.get: counts and nothing else. The connections belong to the customers, and the admin app reads
-- them for one named organization at a time only. A null `only_orgs` covers every organization, and a scoped
-- platform admin gives those of their scope. A null `at_host` covers every server.
create function app.connection_counts(only_orgs uuid[], for_providers text[], at_host text)
returns table (organizations bigint, connections bigint, mailboxes bigint, resources bigint)
language sql stable security definer set search_path = pg_catalog, public, app, pg_temp as $$
  select count(distinct c.org_id), count(*),
    count(*) filter (where exists (
      select from mailboxes m where m.org_id = c.org_id and m.connection_id = c.id and m.state <> 'removed')),
    coalesce(sum(jsonb_array_length(c.granted_resources)), 0)::bigint
  from connections c
  where app.is_admin_app() and c.state not in ('connecting', 'removed')
    and c.provider = any (for_providers)
    and (only_orgs is null or c.org_id = any (only_orgs))
    and (at_host is null or c.host = at_host)
$$;
select app.expose('app.connection_counts(uuid[], text[], text)', 'superseo_admin');

-- connector.quota_set: the platform's team changes what each named organization may take, and each of them reads
-- that in its own access log (D48, 24 section 13). The call works in no organization, so it can write into none
-- itself. The caller is the one of the transaction.
create function app.log_provider_app_share(app_id uuid, org_ids uuid[], by_name text, by_login uuid, by_client text)
returns void
language sql security definer set search_path = pg_catalog, public, app, pg_temp as $$
  insert into access_log (org_id, kind, operation, record_kind, record_id, subject, caller_kind, identity_id,
    person_name, login_id, client_name)
  select o.id, 'admin_operation', 'connector.quota_set', 'connector', a.id, a.name, app.caller_kind(),
    app.identity_id(), by_name, by_login, by_client
  from provider_apps a, organizations o
  where app.is_admin_app() and a.id = app_id and o.id = any (org_ids)
$$;
select app.expose('app.log_provider_app_share(uuid, uuid[], text, uuid, text)', 'superseo_admin');
