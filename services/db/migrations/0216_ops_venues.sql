-- "Let the platform post here as me" is read from the community's entry and then from the site's (chapter 13
-- section 5.13). A community takes over what the site's entry says, so its own "off" has to be written down: "so an
-- admin can keep one subreddit by hand". It has a column of its own beside `autopost`, whose every key is an
-- account that the switch is on for. The shape is the same, {"<account id>": {"by": ..., "at": ...}}, and an
-- account is in one of the two at most. An entry of a whole site needs no "off": there it is off where it is not on.
alter table org_venue_overrides
  add column autopost_off jsonb not null default '{}'
    constraint org_venue_overrides_autopost_off_check check (jsonb_typeof(autopost_off) = 'object');

-- How many organizations have something of their own for each place, as `AdminRulebook` shows it. Chapter 28
-- section 3, screen AdminRulebook. The admin app reads the overrides of one organization that it names, and never
-- those of all. Here it learns numbers alone: no organization, no person and no value of an override. `scope` has
-- the organizations of a scoped admin, and is null for everybody else.
create function app.venue_override_counts(scope uuid[])
returns table (
  venue_id uuid,
  organizations integer,
  routes integer,
  tighter integer,
  paused integer,
  posts_as_you integer
)
language sql stable security definer
set search_path = pg_catalog, public, app, pg_temp as $$
  select o.venue_id,
         count(*)::integer,
         count(*) filter (where o.listen_route is not null or o.post_route is not null
           or o.reply_route is not null)::integer,
         count(*) filter (where o.text_tier is not null or o.pacing is not null)::integer,
         count(*) filter (where o.paused_at is not null)::integer,
         count(*) filter (where o.autopost <> '{}')::integer
    from org_venue_overrides o
   where app.is_admin_app()
     and (scope is null or o.org_id = any (scope))
     and (o.listen_route is not null or o.post_route is not null or o.reply_route is not null
       or o.text_tier is not null or o.pacing is not null or o.paused_at is not null or o.autopost <> '{}'
       or o.autopost_off <> '{}')
   group by o.venue_id
$$;
select app.expose('app.venue_override_counts(uuid[])', 'superseo_admin');

-- An event of a rulebook entry in every organization that has a product there. Chapter 21 section 25.1: such an
-- event is written once for the platform and once for each of them. The call of the admin app writes the
-- platform's own row, with who did it, and this writes the others, which name nobody of the platform.
create function app.tell_tied_of_venue(venue uuid, event_name text, was text, became text) returns integer
language plpgsql security definer set search_path = pg_catalog, public, app, pg_temp as $$
declare
  told integer;
begin
  if event_name not in ('venue.verified', 'venue.changed') then
    raise exception '% is not an event of a decision about a rulebook entry', event_name;
  end if;
  insert into events (org_id, name, record_kind, record_id, state_before, state_after, caller_kind)
  select distinct p.org_id, event_name, 'venue', venue, was, became, 'job'
    from product_venues p
   where p.venue_id = venue;
  get diagnostics told = row_count;
  return told;
end
$$;
select app.expose('app.tell_tied_of_venue(uuid, text, text, text)', 'superseo_admin');

-- The platform's answer to what organizations asked about a place. Chapter 13 section 5.12. A decision about
-- one entry answers all of them at once, and the admin app writes a request only of an organization it names.
create function app.answer_venue_requests(asked uuid[], venue uuid, words text) returns integer
language plpgsql security definer set search_path = pg_catalog, public, app, pg_temp as $$
declare
  answered integer;
begin
  if words = '' then
    raise exception 'An answer has words';
  end if;
  update venue_requests r
     set state = 'answered', answer = words, answered_at = app.now(), answered_by = app.identity_id(),
         venue_id = coalesce(r.venue_id, venue)
   where r.id = any (asked) and r.state = 'asked';
  get diagnostics answered = row_count;
  return answered;
end
$$;
select app.expose('app.answer_venue_requests(uuid[], uuid, text)', 'superseo_admin');
