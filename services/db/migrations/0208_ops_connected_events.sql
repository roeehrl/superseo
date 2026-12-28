-- What a webhook missed before it was resumed, and moving a digest to another time. Chapter 01 section 8,
-- chapter 05 section 6.4.

-- A resume begins again with the next event, so `sends_after_number` moves past what never arrived. This keeps
-- where that began, for as long as the events themselves are kept.
alter table webhooks
  add column missed_after_number bigint
    constraint webhooks_missed_after_number_check check (missed_after_number >= 0);
comment on column webhooks.missed_after_number is
  'Set by a resume: the number after which the address missed events, to read them with event.list. Empty: none';

-- What waits for a person's next digest goes to the new time when they change it. The table is append-only for
-- the programs, and `due_at` is part of its key, so it comes through here. A row whose time has passed may be in
-- a digest that is going out now, and stays. Of two rows of one notice the first is moved.
create function app.move_digest(of_member uuid, next_at timestamptz) returns integer
language sql security definer set search_path = pg_catalog, public, app, pg_temp as $$
  with moved as (
    update notification_deliveries d set due_at = next_at
    where d.org_id = app.org_id() and d.membership_id = of_member and d.channel = 'digest'
      and d.sent_at is null and d.failed_reason is null
      and d.due_at > app.now() and d.due_at <> next_at
      and not exists (
        select from notification_deliveries o
        where o.org_id = d.org_id and o.notification_id = d.notification_id
          and o.membership_id = d.membership_id and o.channel = 'digest' and o.id <> d.id
          and (o.due_at = next_at or (o.due_at > app.now() and o.sent_at is null and o.id < d.id)))
    returning 1
  )
  select count(*)::integer from moved
$$;
select app.expose('app.move_digest(uuid, timestamptz)', 'superseo_api');
