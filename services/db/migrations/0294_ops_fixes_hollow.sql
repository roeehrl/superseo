-- What the operations had shown and nothing had written. Chapters 14, 15, 24 and 25.

-- The edge asks whether a name that points at it is one of a customer, before it takes a certificate for it: the
-- opt-out host of a mailbox that is connected (14 section 7), and the host of a short link (15 section 9.2). There
-- is no caller, and the answer is one yes or no.
create function app.is_edge_host(host text) returns boolean
language sql stable security definer set search_path = pg_catalog, public, app, pg_temp as $$
  select exists (select from public.mailboxes m
      where m.state <> 'removed' and not m.is_free_address and 'reach.' || lower(m.domain::text) = lower(host))
    or exists (select from public.links l
      where l.form = 'short' and l.retired_at is null and lower(l.short_host) = lower(host))
$$;
select app.expose('app.is_edge_host(text)', 'superseo_api');

-- Three kinds of security event that a program notices outside of any record: a refusal by a database policy, which
-- undid the transaction it happened in, a request to the admin server from the internet, and something shaped like a
-- secret that was about to be written to a log. Chapter 24 sections 13 and 16, chapter 25 section 9. Ids only: the
-- organization, the person and the run of the caller, where there is one.
create function app.note_security_event(what text) returns void
language plpgsql security definer set search_path = pg_catalog, public, app, pg_temp as $$
begin
  if what not in ('policy_refusal', 'admin_name_public', 'secret_in_log') then
    raise exception '% is written with its record', what;
  end if;
  insert into security_events (kind, org_id, identity_id, run_id)
  values (what, (select o.id from organizations o where o.id = app.org_id()), app.identity_id(), app.run_id());
end
$$;
select app.expose('app.note_security_event(text)', 'superseo_api', 'superseo_admin', 'superseo_system');
