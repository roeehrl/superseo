-- What the admin screens of sending health read past the policies, the terms an organization has its plan on,
-- and the one way onto a plan. Chapter 18b section 5.3, chapter 23 section 18, chapter 27 section 18. The admin
-- app reads one named organization at a time, and some of what is counted here is behind a wall it never passes.
-- So each function that reads it answers labels and counts, and nothing that was written in a message.

-- abuse.list: what the platform sent for each of these organizations, by its way out, between two days in the
-- organization's own time zone. Emails are counted in mail_health.
create function app.outbound_counts(only_orgs uuid[], first_day date, last_day date)
returns table (org_id uuid, route text, sent bigint)
language sql stable security definer set search_path = pg_catalog, public, app, pg_temp as $$
  select p.org_id, p.route, count(*)
  from placements p join organizations o on o.id = p.org_id
  where app.is_admin_app() and p.org_id = any (only_orgs)
    and p.posted_at >= first_day::timestamp at time zone o.time_zone
    and p.posted_at < (last_day + 1)::timestamp at time zone o.time_zone
  group by p.org_id, p.route
$$;
select app.expose('app.outbound_counts(uuid[], date, date)', 'superseo_admin');

-- abuse.list, abuse.get: the label a mailbox goes by. It is the label of its connection. Without one it is named
-- by its domain, and never by its whole address.
create function app.mailbox_labels(only_orgs uuid[])
returns table (mailbox_id uuid, label text)
language sql stable security definer set search_path = pg_catalog, public, app, pg_temp as $$
  select m.id, coalesce(nullif(c.label, ''), 'Mailbox at ' || m.domain::text)
  from mailboxes m
  left join connections c on c.org_id = m.org_id and c.id = m.connection_id
  where app.is_admin_app() and m.org_id = any (only_orgs)
$$;
select app.expose('app.mailbox_labels(uuid[])', 'superseo_admin');

-- abuse.list, abuse.get and abuse.sending_suspend: the released emails of each mailbox that have not left, all
-- of them, and those of a sequence that is paused.
create function app.waiting_mail(only_orgs uuid[])
returns table (org_id uuid, mailbox_id uuid, sequences bigint, messages bigint, paused_sequences bigint,
  paused_messages bigint)
language sql stable security definer set search_path = pg_catalog, public, app, pg_temp as $$
  select s.org_id, s.mailbox_id, count(distinct s.id), count(*),
    count(distinct s.id) filter (where s.state <> 'running'), count(*) filter (where s.state <> 'running')
  from sequences s
  join sequence_messages m on m.org_id = s.org_id and m.sequence_id = s.id
  where app.is_admin_app() and s.org_id = any (only_orgs)
    and s.state in ('running', 'paused', 'paused_itself') and m.state in ('planned', 'retrying')
  group by s.org_id, s.mailbox_id
$$;
select app.expose('app.waiting_mail(uuid[])', 'superseo_admin');

-- abuse.notice_list: a notice is read once a person of the platform saw it (27 section 18). The list is a READ,
-- so this is the one change it can make.
create function app.read_provider_notices(ids uuid[]) returns void
language sql security definer set search_path = pg_catalog, public, app, pg_temp as $$
  update provider_notices set state = 'read', read_at = app.now(), read_by = app.identity_id()
  where app.is_admin_app() and app.caller_kind() = 'person' and state = 'new' and id = any (ids)
$$;
select app.expose('app.read_provider_notices(uuid[])', 'superseo_admin');

-- mail_health: how often the mailbox paused itself on that day. "Same mailbox pausing itself, times in 28 days" of
-- the mockup AdminAbuse, for chapter 23 section 18. Events are kept for 14 days and could not answer it.
alter table mail_health add column self_pauses integer not null default 0
  constraint mail_health_self_pauses_check check (self_pauses >= 0);

-- Counted where the state changes, so that no way into the state can leave the count out.
create function app.count_self_pause() returns trigger
language plpgsql set search_path = pg_catalog, public, app, pg_temp as $$
begin
  insert into mail_health (org_id, mailbox_id, day, self_pauses)
  select new.org_id, new.id, (app.now() at time zone o.time_zone)::date, 1
  from organizations o where o.id = new.org_id
  on conflict on constraint mail_health_day_key do update set self_pauses = mail_health.self_pauses + 1;
  return null;
end
$$;
create trigger mailboxes_count_self_pause after update of state on mailboxes
  for each row when (new.state = 'paused_itself' and old.state is distinct from new.state)
  execute function app.count_self_pause();

-- plan_terms: the name, the price and the price's id at the payment provider that the organization was given
-- with its plan. They stay when the plan is saved again, as its limits do (chapter 20, plan.save). Empty: it was
-- never assigned its plan, and has the plan as it is.
-- plan_ends_on: the last day of a paid plan that was cancelled (chapter 20, billing.cancel).
-- billing_change: a change of the paid plan that the owner approved and the payment provider has not carried
-- out: what is asked of it, and why it refused.
alter table organizations
  add column plan_terms jsonb
    constraint organizations_plan_terms_check check (jsonb_typeof(plan_terms) = 'object'),
  add column plan_ends_on date,
  add column billing_change jsonb
    constraint organizations_billing_change_check check (jsonb_typeof(billing_change) = 'object');

-- plan.save: those on the plan that never got its terms keep the ones it had. Answers how many there were.
create function app.keep_plan_terms(on_plan text, terms jsonb) returns integer
language plpgsql security definer set search_path = pg_catalog, public, app, pg_temp as $$
declare kept integer;
begin
  if not app.is_admin_app() then
    raise exception 'The platform alone saves a plan' using errcode = 'insufficient_privilege';
  end if;
  update organizations set plan_terms = terms where plan = on_plan and plan_terms is null;
  get diagnostics kept = row_count;
  return kept;
end
$$;
select app.expose('app.keep_plan_terms(text, jsonb)', 'superseo_admin');

-- plan.assign, and the jobs of billing.plan_change and billing.cancel: puts the caller's organization on a plan
-- and gives it a copy of the plan's terms and limits as they are now, so that a later change of the plan does not
-- reach it before the plan is assigned again (chapter 20). The main role reads the limits and never writes them.
-- It gets its organization on a plan that is offered, on the one that the payment provider was asked for, on
-- Internal once the paid plan is over, and on no other. A limit that the organization was given of its own stays.
create function app.assign_plan(new_plan text, limit_keys text[]) returns void
language plpgsql security definer set search_path = pg_catalog, public, app, pg_temp as $$
begin
  if app.org_id() is null then
    raise exception 'A plan is assigned to one organization' using errcode = 'insufficient_privilege';
  end if;
  if not app.is_admin_app() and not exists (
    select from platform_settings s where s.key = 'plan.' || new_plan and s.value -> 'is_offered' = 'true'::jsonb
  ) and not exists (
    select from organizations o where o.id = app.org_id()
      and (o.billing_change #>> '{to,key}' = new_plan
        or (new_plan = 'internal' and o.plan_ends_on < (app.now() at time zone o.time_zone)::date))
  ) then
    raise exception 'This plan is not offered' using errcode = 'insufficient_privilege';
  end if;
  update organizations set plan = new_plan, plan_ends_on = null, plan_terms = (
    select jsonb_build_object('name', s.value -> 'name', 'price', s.value -> 'price',
      'payment_ref', s.value -> 'payment_ref')
    from platform_settings s where s.key = 'plan.' || new_plan
  ) where id = app.org_id();
  delete from plan_limits where source = 'assigned' and org_id = app.org_id();
  insert into plan_limits (source, plan, org_id, key, value, set_by)
  select 'assigned', new_plan, app.org_id(), k.key, p.value, app.identity_id()
  from unnest(limit_keys) as k (key)
  left join plan_limits p on p.source = 'plan' and p.plan = new_plan and p.key = k.key;
end
$$;
select app.expose('app.assign_plan(text, text[])', 'superseo_api', 'superseo_admin');
