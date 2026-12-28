-- A check that stopped a draft and passed later still counts among those that stopped it. Chapter 20
-- (draft.summary: how often each check stopped them).
--
-- A row holds only the result that stands now, and its events are kept for days while the summary covers up to
-- a year. Whoever writes the result, the first failure of the row leaves its moment here.
alter table guardrail_checks
  add column first_failed_at timestamptz;

create function app.keep_first_failure() returns trigger
  language plpgsql
  set search_path = pg_catalog, public, app, pg_temp
as $$
begin
  new.first_failed_at := case
    when tg_op = 'UPDATE' and old.first_failed_at is not null then old.first_failed_at
    when new.result = 'fail' then app.now()
    else new.first_failed_at
  end;
  return new;
end
$$;

create trigger keep_first_failure before insert or update on guardrail_checks for each row
  execute function app.keep_first_failure();

-- What stands failed, or was accepted by a person after it failed.
update guardrail_checks set first_failed_at = coalesce(ran_at, created_at) where result in ('fail', 'overridden');
