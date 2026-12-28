-- What the group sample needs besides the tables of 0060. Chapter 10 section 4.2.

-- Since when the rounds open on this day of the week. A changed day counts from its next midnight on: without this
-- the last such day before the change, or the day of the change itself, would look like an opening that was missed,
-- and a paid round would open at once. Empty: the day was never changed. Chapter 27 names no field for it.
alter table products add column sample_day_set_at timestamptz;

create function app.touch_sample_day() returns trigger
language plpgsql set search_path = pg_catalog, public, app, pg_temp as $$
begin
  new.sample_day_set_at := app.now();
  return new;
end
$$;
create trigger touch_sample_day before update of sample_day on products for each row
  when (old.sample_day is distinct from new.sample_day) execute function app.touch_sample_day();
