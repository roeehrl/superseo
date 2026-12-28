-- The answer to what organizations asked about a place reaches each of them: its page reads again, and its access
-- log says who of the platform answered. Chapter 24 section 12 (D48), chapter 20 section 5, chapter 21 section 25.1.

-- As before, and with the event "a review closed" in each organization that was answered. One that has a product
-- there may have the event of this decision already (app.tell_tied_of_venue), and is told once. A place that is not
-- in the rulebook has no record that an event could name.
create or replace function app.answer_venue_requests(asked uuid[], venue uuid, words text) returns integer
language plpgsql security definer set search_path = pg_catalog, public, app, pg_temp as $$
declare
  answered integer;
begin
  if words = '' then
    raise exception 'An answer has words';
  end if;
  with changed as (
    update venue_requests r
       set state = 'answered', answer = words, answered_at = app.now(), answered_by = app.identity_id(),
           venue_id = coalesce(r.venue_id, venue)
     where r.id = any (asked) and r.state = 'asked'
    returning r.org_id
  ), told as (
    insert into events (org_id, name, record_kind, record_id, state_before, state_after, caller_kind)
    select distinct c.org_id, 'venue.verified', 'venue', v.id, v.verify_state, v.verify_state, 'job'
      from changed c join venues v on v.id = venue
     where not exists (select from events e where e.org_id = c.org_id and e.record_kind = 'venue'
             and e.record_id = v.id and e.name in ('venue.changed', 'venue.verified') and e.at = app.now())
  )
  select count(*) into answered from changed;
  return answered;
end
$$;

-- venue.change_approve and venue.change_reject: a decision names a change and no organization, and answers the
-- requests of several. Each of those organizations has one row in its access log, whoever of the platform decided.
-- The requests are locked first, so the rows are of those that this call answered.
create function app.answer_venue_requests_by(asked uuid[], venue uuid, words text, by_operation text,
  by_login_id uuid, by_name text, by_client text) returns integer
language plpgsql security definer set search_path = pg_catalog, public, app, pg_temp as $$
declare
  waiting uuid[];
  answered integer;
begin
  if not app.is_admin_app() or by_operation not in ('venue.change_approve', 'venue.change_reject') then
    raise exception '% does not answer requests about a place', by_operation;
  end if;
  waiting := array(select r.id from venue_requests r
    where r.id = any (asked) and r.state = 'asked' order by r.id for update);
  answered := app.answer_venue_requests(waiting, venue, words);
  insert into access_log (org_id, kind, operation, record_kind, record_id, subject, caller_kind, identity_id,
    login_id, person_name, client_name)
  select distinct on (r.org_id) r.org_id, 'admin_operation', by_operation, 'venue_request', r.id,
    coalesce((select v.name from venues v where v.id = r.venue_id), r.name), app.caller_kind(), app.identity_id(),
    by_login_id, by_name, by_client
  from venue_requests r where r.id = any (waiting)
  order by r.org_id, r.created_at, r.id;
  return answered;
end
$$;
select app.expose('app.answer_venue_requests_by(uuid[], uuid, text, text, uuid, text, text)', 'superseo_admin');
