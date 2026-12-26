-- run as: connection
--
-- The base every later migration stands on: extensions, the five database roles, the settings of the
-- caller, and the helpers that give a table its shape in one line.
--
-- Sources: chapter 24 section 2, chapter 27 sections 1 and 20, chapter 26 section 5, chapter 25 section 7.
-- This file runs as the connecting user, who must be a superuser the first time. Every other migration
-- runs as superseo_owner, so the tables and the functions belong to that role.

create extension if not exists vector with schema public;
create extension if not exists pg_trgm with schema public;
create extension if not exists citext with schema public;
create extension if not exists pgcrypto with schema public;

-- Roles belong to the whole server, not to one database. Two databases can be migrated at the same
-- moment, so a role that has just been made by the other one is not an error.
do $$
declare
  wanted record;
begin
  for wanted in
    select * from (values
      -- Owns the tables. Never used while serving. It passes the policies because the functions it owns
      -- work across organizations: partition upkeep, deleting what is past its kept-for period.
      ('superseo_owner', 'bypassrls'),
      ('superseo_api', 'nobypassrls'),
      ('superseo_admin', 'nobypassrls'),
      ('superseo_system', 'nobypassrls'),
      -- Reads every row of every organization, and writes nothing.
      ('superseo_backup', 'bypassrls')
    ) as r (name, rls)
  loop
    if not exists (select from pg_roles where rolname = wanted.name) then
      begin
        execute format('create role %I login nosuperuser nocreatedb nocreaterole %s', wanted.name, wanted.rls);
      exception when duplicate_object or unique_violation then
        null;
      end;
    end if;
  end loop;
end
$$;

do $$
begin
  execute format('revoke all on database %I from public', current_database());
  execute format('grant connect, create, temporary on database %I to superseo_owner', current_database());
  execute format('grant connect on database %I to superseo_api, superseo_admin, superseo_system, superseo_backup',
    current_database());
end
$$;

revoke all on schema public from public;
grant usage, create on schema public to superseo_owner;
grant usage on schema public to superseo_api, superseo_admin, superseo_system, superseo_backup;

-- The runner made this schema for its own record of applied files.
alter schema app owner to superseo_owner;
alter table app.schema_migrations owner to superseo_owner;
grant usage on schema app to superseo_api, superseo_admin, superseo_system, superseo_backup;
grant select on app.schema_migrations to superseo_api, superseo_admin, superseo_system, superseo_backup;

set local role superseo_owner;

-- A new function can be called by nobody until app.expose names who may.
alter default privileges for role superseo_owner revoke execute on functions from public;

-- ---------------------------------------------------------------------------------------------------
-- Who may call a function
-- ---------------------------------------------------------------------------------------------------

create function app.expose(f regprocedure, variadic roles name[]) returns void
language plpgsql as $$
declare
  r name;
begin
  execute format('revoke all on function %s from public', f);
  foreach r in array roles loop
    execute format('grant execute on function %s to %I', f, r);
  end loop;
end
$$;

-- ---------------------------------------------------------------------------------------------------
-- The caller, as set for one transaction. An empty setting reads as null, and null matches no row.
-- ---------------------------------------------------------------------------------------------------

create function app.caller_kind() returns text
language sql stable parallel safe as $$ select nullif(current_setting('app.caller_kind', true), '') $$;

create function app.identity_id() returns uuid
language sql stable parallel safe as $$ select nullif(current_setting('app.identity_id', true), '')::uuid $$;

create function app.app() returns text
language sql stable parallel safe as $$ select nullif(current_setting('app.app', true), '') $$;

create function app.org_id() returns uuid
language sql stable parallel safe as $$ select nullif(current_setting('app.org_id', true), '')::uuid $$;

create function app.role() returns text
language sql stable parallel safe as $$ select nullif(current_setting('app.role', true), '') $$;

create function app.agent_type() returns text
language sql stable parallel safe as $$ select nullif(current_setting('app.agent_type', true), '') $$;

create function app.run_id() returns uuid
language sql stable parallel safe as $$ select nullif(current_setting('app.run_id', true), '')::uuid $$;

create function app.product_id() returns uuid
language sql stable parallel safe as $$ select nullif(current_setting('app.product_id', true), '')::uuid $$;

create function app.is_admin_app() returns boolean
language sql stable parallel safe as $$ select coalesce(current_setting('app.app', true), '') = 'admin' $$;

-- The one clock. The database factory hands the time of the program's clock to every transaction, so a
-- column default agrees with the code, and a test that moves its clock moves the database with it.
create function app.now() returns timestamptz
language sql stable parallel safe as $$
  select coalesce(nullif(current_setting('app.now', true), '')::timestamptz, pg_catalog.now())
$$;

do $$
declare
  f text;
begin
  foreach f in array array['caller_kind', 'identity_id', 'app', 'org_id', 'role', 'agent_type', 'run_id',
    'product_id', 'is_admin_app', 'now']
  loop
    perform app.expose(format('app.%I()', f)::regprocedure,
      'superseo_api', 'superseo_admin', 'superseo_system', 'superseo_backup');
  end loop;
end
$$;

-- ---------------------------------------------------------------------------------------------------
-- Pieces the shapes are built from
-- ---------------------------------------------------------------------------------------------------

create function app.has_column(t regclass, column_name text) returns boolean
language sql stable as $$
  select exists (
    select from pg_attribute where attrelid = t and attname = column_name and attnum > 0 and not attisdropped
  )
$$;

create function app.touch_updated_at() returns trigger
language plpgsql as $$
begin
  new.updated_at := app.now();
  return new;
end
$$;

-- What every shape does first: the policies are on and hold for the owner too, nobody has a grant, the
-- backup can read, and updated_at keeps itself.
create function app.begin_shape(t regclass) returns void
language plpgsql as $$
begin
  if exists (select from pg_policy where polrelid = t) then
    raise exception '% has a shape already', t;
  end if;
  execute format('alter table %s enable row level security', t);
  execute format('alter table %s force row level security', t);
  execute format('revoke all on table %s from public, superseo_api, superseo_admin, superseo_system', t);
  execute format('grant select on table %s to superseo_backup', t);
  if app.has_column(t, 'updated_at') then
    execute format('create trigger touch_updated_at before update on %s for each row '
      'execute function app.touch_updated_at()', t);
  end if;
end
$$;

create function app.check_org_column(t regclass, platform_rows text) returns void
language plpgsql as $$
declare
  is_required boolean;
begin
  if platform_rows not in ('none', 'shared', 'hidden') then
    raise exception 'platform_rows is none, shared or hidden, not %', platform_rows;
  end if;
  select attnotnull into is_required from pg_attribute
    where attrelid = t and attname = 'org_id' and not attisdropped;
  if is_required is null then
    raise exception '% has no column org_id', t;
  end if;
  if is_required <> (platform_rows = 'none') then
    raise exception '%.org_id must be %', t,
      case when platform_rows = 'none' then 'not null' else 'nullable, because it also holds platform rows' end;
  end if;
end
$$;

-- The admin app's reach into a customer's table.
--   admin_read   none     no grant
--                named    the rows of the one organization the transaction names: "View as", and an admin
--                         operation that takes an organization
--                all      also the rows of every organization while none is named: lists and counts
--   admin_write  none     no grant
--                named    rows of the named organization
--                support  the same, and only inside a "View as" session whose writing is turned on
create function app.grant_admin(t regclass, admin_read text, admin_write text, platform_rows text, verbs text)
returns void
language plpgsql as $$
declare
  own text := case when platform_rows = 'none' then 'org_id = app.org_id()'
    else 'org_id is not distinct from app.org_id()' end;
  who text;
begin
  if admin_read not in ('none', 'named', 'all') then
    raise exception 'admin_read is none, named or all, not %', admin_read;
  end if;
  if admin_write not in ('none', 'named', 'support') then
    raise exception 'admin_write is none, named or support, not %', admin_write;
  end if;
  if admin_read = 'none' and admin_write <> 'none' then
    raise exception 'The admin app cannot write %, which it cannot read', t;
  end if;
  if admin_read <> 'none' then
    execute format('grant select on table %s to superseo_admin', t);
    execute format('create policy admin_read on %s for select to superseo_admin using (app.is_admin_app() and %s)',
      t, case when admin_read = 'all' then '(app.org_id() is null or org_id = app.org_id())' else own end);
  end if;
  if admin_write <> 'none' then
    who := 'app.is_admin_app()' || case when admin_write = 'support' then ' and app.caller_kind() = ''support''' else '' end;
    execute format('grant %s on table %s to superseo_admin', verbs, t);
    if verbs = 'insert' then
      execute format('create policy admin_write on %s for insert to superseo_admin with check (%s and %s)', t, who, own);
    else
      execute format('create policy admin_write on %s for all to superseo_admin using (%s and %s) with check (%s and %s)',
        t, who, own, who, own);
    end if;
  end if;
end
$$;

-- ---------------------------------------------------------------------------------------------------
-- The six shapes. A migration calls one of these once for each table, after the table is complete.
-- ---------------------------------------------------------------------------------------------------

-- org: a customer's table. The row's organization equals the caller's, for reading and for writing.
--   platform_rows  none    every row has an organization
--                  shared  a row without one belongs to the platform, and the main app reads it
--                  hidden  a row without one belongs to the platform, and the main app does not read it.
--                          A job with no organization may add one
--   api_write      false   the main app only reads: the platform team writes the rows
create function app.shape_org(
  t regclass,
  admin_read text default 'named',
  admin_write text default 'none',
  platform_rows text default 'none',
  api_write boolean default true
) returns void
language plpgsql as $$
begin
  perform app.check_org_column(t, platform_rows);
  perform app.begin_shape(t);
  execute format('grant select on table %s to superseo_api', t);
  if platform_rows = 'shared' then
    execute format('create policy tenant_read on %s for select to superseo_api '
      'using (org_id is null or org_id = app.org_id())', t);
  elsif not api_write then
    execute format('create policy tenant_read on %s for select to superseo_api using (org_id = app.org_id())', t);
  end if;
  if api_write then
    execute format('grant insert, update, delete on table %s to superseo_api', t);
    execute format('create policy tenant on %s for all to superseo_api '
      'using (org_id = app.org_id()) with check (%s)', t,
      case when platform_rows = 'hidden' then 'org_id is not distinct from app.org_id()'
        else 'org_id = app.org_id()' end);
  end if;
  perform app.grant_admin(t, admin_read, admin_write, platform_rows, 'insert, update, delete');
end
$$;

-- org_private: a customer's table whose rows belong to one person until they are shared. Always walled.
-- The table carries both columns itself, so that the policy needs no join.
create function app.shape_org_private(
  t regclass,
  owner_column text default 'owner_identity_id',
  shared_column text default 'is_shared'
) returns void
language plpgsql as $$
declare
  rule text := format('org_id = app.org_id() and (%I = app.identity_id() or %I)', owner_column, shared_column);
begin
  perform app.check_org_column(t, 'none');
  perform app.begin_shape(t);
  execute format('grant select, insert, update, delete on table %s to superseo_api', t);
  execute format('create policy tenant on %s for all to superseo_api using (%s) with check (%s)', t, rule, rule);
end
$$;

-- platform: a table with no organization. The main app reads it and the admin app writes it.
--   api_write  true  for a table that the main API has to write too, such as the clients its own sign-in
--                    flow registers
create function app.shape_platform(t regclass, api_write boolean default false) returns void
language plpgsql as $$
begin
  if app.has_column(t, 'org_id') and exists (
    select from pg_attribute where attrelid = t and attname = 'org_id' and attnotnull
  ) then
    raise exception '% requires an organization in every row. Is it an org table?', t;
  end if;
  perform app.begin_shape(t);
  execute format('grant select on table %s to superseo_api, superseo_admin', t);
  execute format('create policy platform_read on %s for select to superseo_api, superseo_admin using (true)', t);
  execute format('grant insert, update, delete on table %s to superseo_admin', t);
  execute format('create policy platform_write on %s for all to superseo_admin '
    'using (app.is_admin_app()) with check (app.is_admin_app())', t);
  if api_write then
    execute format('grant insert, update, delete on table %s to superseo_api', t);
    execute format('create policy platform_api_write on %s for all to superseo_api using (true) with check (true)', t);
  end if;
end
$$;

-- secret: a table of secret values, with no grant at all to superseo_admin.
--   holder  org       a customer's secret, under the customer's policy
--           platform  the platform's own. The main app's role reads it, to use it. It is written through a
--                     function that is exposed to superseo_admin, so the admin app can set a value and can
--                     never read one back
create function app.shape_secret(t regclass, holder text default 'org') returns void
language plpgsql as $$
begin
  if holder not in ('org', 'platform') then
    raise exception 'holder is org or platform, not %', holder;
  end if;
  if holder = 'org' then
    perform app.check_org_column(t, 'none');
  end if;
  perform app.begin_shape(t);
  if holder = 'org' then
    execute format('grant select, insert, update, delete on table %s to superseo_api', t);
    execute format('create policy tenant on %s for all to superseo_api '
      'using (org_id = app.org_id()) with check (org_id = app.org_id())', t);
  else
    execute format('grant select on table %s to superseo_api', t);
    execute format('create policy secret_read on %s for select to superseo_api using (true)', t);
  end if;
end
$$;

-- log: a customer's append-only table. The serving roles add rows, and change or delete none. The other
-- words are those of app.shape_org.
create function app.shape_log(
  t regclass,
  admin_read text default 'named',
  admin_write text default 'none',
  platform_rows text default 'none'
) returns void
language plpgsql as $$
begin
  perform app.check_org_column(t, platform_rows);
  perform app.begin_shape(t);
  execute format('grant select, insert on table %s to superseo_api', t);
  execute format('create policy tenant_read on %s for select to superseo_api using (%s)', t,
    case when platform_rows = 'shared' then 'org_id is null or org_id = app.org_id()'
      else 'org_id = app.org_id()' end);
  execute format('create policy tenant_add on %s for insert to superseo_api with check (%s)', t,
    case when platform_rows = 'hidden' then 'org_id is not distinct from app.org_id()'
      else 'org_id = app.org_id()' end);
  perform app.grant_admin(t, admin_read, admin_write, platform_rows, 'insert');
end
$$;

-- person: a table that belongs to one person and to no organization. Both apps have people, so both
-- serving roles have the same policy.
create function app.shape_person(t regclass, identity_column text default 'identity_id') returns void
language plpgsql as $$
declare
  rule text := format('%I = app.identity_id()', identity_column);
begin
  if app.has_column(t, 'org_id') then
    raise exception '% has an org_id, so it is not a person''s table', t;
  end if;
  perform app.begin_shape(t);
  execute format('grant select, insert, update, delete on table %s to superseo_api, superseo_admin', t);
  execute format('create policy own on %s for all to superseo_api, superseo_admin using (%s) with check (%s)',
    t, rule, rule);
end
$$;

-- ---------------------------------------------------------------------------------------------------
-- The marks. Each is called after the shape.
-- ---------------------------------------------------------------------------------------------------

-- walled: no route and no grant in the admin app, in "View as" included.
create function app.mark_walled(t regclass) returns void
language plpgsql as $$
begin
  execute format('revoke all on table %s from superseo_admin', t);
  execute format('drop policy if exists admin_read on %s', t);
  execute format('drop policy if exists admin_write on %s', t);
end
$$;

-- append-only, for a table that keeps another shape than log: a version, a collected value.
create function app.mark_append_only(t regclass) returns void
language plpgsql as $$
begin
  execute format('revoke update, delete, truncate on table %s from superseo_api, superseo_admin', t);
end
$$;

-- monthly: partitioned by month. The months are those of UTC.
create table app.monthly_tables (
  table_name text primary key,
  key_column text not null,
  -- Rows older than this many days are deleted. Empty: they stay until their organization is deleted.
  kept_days integer check (kept_days > 0),
  first_month date not null
);
grant select on app.monthly_tables to superseo_backup;

create function app.create_month(t regclass, month date) returns text
language plpgsql as $$
declare
  first_day date := date_trunc('month', month::timestamp)::date;
  part text := format('%s_y%sm%s', (select relname from pg_class where oid = t),
    to_char(first_day, 'YYYY'), to_char(first_day, 'MM'));
begin
  if to_regclass(format('public.%I', part)) is not null then
    return null;
  end if;
  execute format('create table public.%I partition of %s for values from (%L) to (%L)', part, t,
    first_day::text || ' 00:00:00+00', (first_day + interval '1 month')::date::text || ' 00:00:00+00');
  -- A partition is reached through its parent only. The backup reads it by name.
  execute format('alter table public.%I enable row level security', part);
  execute format('alter table public.%I force row level security', part);
  execute format('grant select on table public.%I to superseo_backup', part);
  return part;
end
$$;

-- Makes the partitions of every monthly table up to months_ahead months after at. A scheduled job calls it.
create function app.ensure_partitions(at timestamptz, months_ahead integer default 3)
returns table (partition_name text)
language plpgsql security definer set search_path = pg_catalog, public, app, pg_temp as $$
declare
  entry record;
  month timestamp;
begin
  for entry in select * from app.monthly_tables order by table_name loop
    for month in
      select generate_series(date_trunc('month', at at time zone 'UTC'),
        date_trunc('month', at at time zone 'UTC') + make_interval(months => months_ahead), interval '1 month')
    loop
      partition_name := app.create_month(format('public.%I', entry.table_name)::regclass, month::date);
      if partition_name is not null then
        return next;
      end if;
    end loop;
  end loop;
end
$$;
select app.expose('app.ensure_partitions(timestamptz, integer)', 'superseo_system');

-- Deletes what is past its kept-for period, and drops the partitions that hold nothing else.
create function app.expire_monthly(at timestamptz)
returns table (table_name text, rows_deleted bigint, partitions_dropped integer)
language plpgsql security definer set search_path = pg_catalog, public, app, pg_temp as $$
declare
  entry record;
  part record;
  cutoff timestamptz;
begin
  for entry in select * from app.monthly_tables m where m.kept_days is not null order by m.table_name loop
    table_name := entry.table_name;
    rows_deleted := 0;
    partitions_dropped := 0;
    cutoff := at - make_interval(days => entry.kept_days);
    for part in
      select c.oid::regclass as name,
        (regexp_match(pg_get_expr(c.relpartbound, c.oid), 'TO \(''([^'']+)''\)'))[1]::timestamptz as ends_at
      from pg_inherits i join pg_class c on c.oid = i.inhrelid
      where i.inhparent = format('public.%I', entry.table_name)::regclass
      order by 2
    loop
      if part.ends_at <= cutoff then
        execute format('drop table %s', part.name);
        partitions_dropped := partitions_dropped + 1;
      end if;
    end loop;
    execute format('delete from public.%I where %I < $1', entry.table_name, entry.key_column) using cutoff;
    get diagnostics rows_deleted = row_count;
    return next;
  end loop;
end
$$;
select app.expose('app.expire_monthly(timestamptz)', 'superseo_system');

-- Marks a table that is partitioned by month and makes its first partitions. The default range is fixed
-- around the clock of the tests, so a test database is the same on whatever day it is made, and it always
-- reaches three months past the day of the migration. ensure_partitions goes on from there. A table that
-- takes in older rows names an earlier first_month.
create function app.mark_monthly(
  t regclass,
  kept_days integer default null,
  first_month date default '2026-10-01',
  last_month date default '2027-07-01'
) returns void
language plpgsql as $$
declare
  key_name text;
  month timestamp;
begin
  select a.attname into key_name
  from pg_partitioned_table p
  join pg_attribute a on a.attrelid = p.partrelid and a.attnum = p.partattrs[0]
  where p.partrelid = t and p.partstrat = 'r' and p.partnatts = 1 and a.atttypid = 'timestamptz'::regtype;
  if key_name is null then
    raise exception '% is not partitioned by range of one timestamptz column', t;
  end if;
  insert into app.monthly_tables values
    ((select relname from pg_class where oid = t), key_name, kept_days, first_month);
  for month in
    select generate_series(first_month::timestamp,
      greatest(last_month::timestamp, date_trunc('month', app.now() at time zone 'UTC') + interval '3 months'),
      interval '1 month')
  loop
    perform app.create_month(t, month::date);
  end loop;
end
$$;
