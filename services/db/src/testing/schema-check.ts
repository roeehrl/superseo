/**
 * Compares a migrated database with the tenancy map, and with the column conventions of CLAUDE.md. Each
 * function returns what is wrong, one sentence for each thing, and an empty list when nothing is.
 */
import pg from 'pg';
import { databaseRoles } from '../pool.ts';
import type { TableShape, TenancyMap } from '../tenancy.ts';

/** The call of the helper in 0001_base.sql that gives a table the shape the map says it has. */
function shapeCalls(shape: TableShape): string[] {
  const text = (value: string) => pg.escapeLiteral(value);
  const calls: string[] = [];
  switch (shape.shape) {
    case 'org':
    case 'log': {
      const options = [
        `admin_read => ${text(shape.adminRead)}`,
        `admin_write => ${text(shape.adminWrite)}`,
        `platform_rows => ${text(shape.platformRows)}`,
      ];
      if (shape.shape === 'org') options.push(`api_write => ${shape.apiWrite}`);
      calls.push(`select app.shape_${shape.shape}('app.twin', ${options.join(', ')})`);
      if (shape.walled) calls.push(`select app.mark_walled('app.twin')`);
      break;
    }
    case 'org_private':
      calls.push(
        `select app.shape_org_private('app.twin', ${text(shape.ownerColumn)}, ${text(shape.sharedColumn)})`,
      );
      break;
    case 'platform':
      calls.push(`select app.shape_platform('app.twin', api_write => ${shape.apiWrite})`);
      break;
    case 'secret':
      calls.push(`select app.shape_secret('app.twin', ${text(shape.holder)})`);
      break;
    case 'person':
      calls.push(`select app.shape_person('app.twin', ${text(shape.identityColumn)})`);
      break;
  }
  if (shape.appendOnly) calls.push(`select app.mark_append_only('app.twin')`);
  return calls;
}

interface Protection {
  owner: string;
  rls: string;
  policies: string;
  grants: string;
  column_grants: string;
}

async function protectionOf(client: pg.ClientBase, table: string): Promise<Protection> {
  const { rows } = await client.query<Protection>(
    `select
      pg_get_userbyid(c.relowner)::text as owner,
      format('enabled %s, forced %s', c.relrowsecurity, c.relforcerowsecurity) as rls,
      coalesce((
        select string_agg(format('%s %s to %s using (%s) check (%s)%s', p.policyname, p.cmd,
          array_to_string(array(select unnest(p.roles) order by 1), '+'), p.qual, p.with_check,
          case when p.permissive = 'PERMISSIVE' then '' else ' restrictive' end), E'\\n' order by p.policyname)
        from pg_policies p where p.schemaname = c.relnamespace::regnamespace::text and p.tablename = c.relname
      ), 'none') as policies,
      coalesce((
        select string_agg(format('%s:%s', pg_get_userbyid(a.grantee), a.privilege_type), ' '
          order by pg_get_userbyid(a.grantee)::text, a.privilege_type)
        from aclexplode(c.relacl) a where a.grantee <> c.relowner
      ), 'none') as grants,
      coalesce((
        select string_agg(a.attname::text, ' ') from pg_attribute a where a.attrelid = c.oid and a.attacl is not null
      ), 'none') as column_grants
    from pg_class c where c.oid = to_regclass($1)`,
    [table],
  );
  const found = rows[0];
  if (found === undefined) throw new Error(`No table ${table}`);
  return found;
}

/**
 * Whether every table is in the map, and has exactly the policies and the grants of its shape. The
 * expected ones come from the helpers themselves, called on an empty table with the same columns, so a
 * policy written by hand cannot pass for a shape. `client` connects as a superuser.
 */
export async function checkTenancy(client: pg.ClientBase, map: TenancyMap): Promise<string[]> {
  const problems: string[] = [];
  await client.query('begin');
  try {
    await client.query('set local role superseo_owner');
    const { rows: tables } = await client.query<{ name: string }>(`
      select c.relname::text as name from pg_class c
      where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p') and not c.relispartition
      order by 1`);
    const existing = new Set(tables.map(({ name }) => name));
    for (const name of existing) {
      if (!(name in map.tables)) problems.push(`${name} is not in the tenancy map`);
    }
    for (const [name, shape] of Object.entries(map.tables)) {
      if (!existing.has(name)) {
        problems.push(`${name} is in the tenancy map and not in the database`);
        continue;
      }
      const actual = await protectionOf(client, `public.${pg.escapeIdentifier(name)}`);
      await client.query('savepoint twin');
      try {
        await client.query(`create table app.twin (like public.${pg.escapeIdentifier(name)})`);
        for (const call of shapeCalls(shape)) await client.query(call);
        const expected = await protectionOf(client, 'app.twin');
        for (const part of Object.keys(expected) as (keyof Protection)[]) {
          if (actual[part] === expected[part]) continue;
          problems.push(
            `${name}: ${part} is not that of the shape ${shape.shape}\n  expected ${expected[part]}\n  found    ${actual[part]}`,
          );
        }
      } catch (error) {
        problems.push(`${name}: ${error instanceof Error ? error.message : error}`);
      }
      await client.query('rollback to savepoint twin');
    }
    problems.push(...(await checkMonthly(client, map)));
    problems.push(...(await checkFunctions(client, map)));
    problems.push(...(await checkOtherRelations(client)));
  } finally {
    await client.query('rollback');
  }
  return problems;
}

async function checkMonthly(client: pg.ClientBase, map: TenancyMap): Promise<string[]> {
  const problems: string[] = [];
  const { rows } = await client.query<{
    name: string;
    is_partitioned: boolean;
    days: number | null;
    marked: boolean;
  }>(`
    select c.relname::text as name, c.relkind = 'p' as is_partitioned, m.kept_days as days,
      m.table_name is not null as marked
    from pg_class c left join app.monthly_tables m on m.table_name = c.relname
    where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p') and not c.relispartition`);
  for (const { name, is_partitioned, days, marked } of rows) {
    const shape = map.tables[name];
    if (shape === undefined) continue;
    if (is_partitioned !== marked)
      problems.push(`${name} is partitioned and not marked with app.mark_monthly`);
    if (marked !== (shape.monthly !== null) || days !== (shape.monthly?.keptDays ?? null)) {
      problems.push(
        `${name}: monthly in the map is ${JSON.stringify(shape.monthly)}, in the database ${
          marked ? `kept ${days ?? 'forever'}` : 'not'
        }`,
      );
    }
  }
  const { rows: open } = await client.query<{ name: string }>(`
    select c.relname::text as name from pg_class c
    where c.relnamespace = 'public'::regnamespace and c.relispartition and c.relkind = 'r'
      and (not c.relrowsecurity or not c.relforcerowsecurity
        or exists (select from pg_policy p where p.polrelid = c.oid)
        or exists (select from aclexplode(c.relacl) a
          where a.grantee not in (c.relowner, 'superseo_backup'::regrole)))`);
  for (const { name } of open) problems.push(`${name} is a partition that can be reached past its parent`);
  return problems;
}

async function checkFunctions(client: pg.ClientBase, map: TenancyMap): Promise<string[]> {
  const problems: string[] = [];
  const { rows } = await client.query<{
    name: string;
    is_definer: boolean;
    has_path: boolean;
    callers: string[];
  }>(`
    select format('%s.%I(%s)', p.pronamespace::regnamespace, p.proname, oidvectortypes(p.proargtypes)) as name,
      p.prosecdef as is_definer,
      exists (select from unnest(p.proconfig) c where c like 'search\\_path=pg\\_catalog, %pg\\_temp') as has_path,
      array(
        select case when a.grantee = 0 then 'public' else pg_get_userbyid(a.grantee)::text end
        from aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a where a.grantee <> p.proowner order by 1
      ) as callers
    from pg_proc p
    where p.pronamespace in ('public'::regnamespace, 'app'::regnamespace)
      and not exists (select from pg_depend d where d.classid = 'pg_proc'::regclass and d.objid = p.oid and d.deptype = 'e')
    order by 1`);
  // The map may write timestamptz, as the migrations do.
  const long = (name: string) => name.replaceAll('timestamptz', 'timestamp with time zone');
  const listed = new Map(
    Object.entries(map.functions).map(([name, roles]) => [long(name), [...roles].sort()]),
  );
  for (const { name, is_definer, has_path, callers } of rows) {
    if (callers.includes('public')) problems.push(`${name} can be called by everyone. Use app.expose`);
    const roles = listed.get(name);
    listed.delete(name);
    if (!is_definer) {
      if (roles !== undefined) problems.push(`${name} is in the tenancy map and is not security definer`);
      continue;
    }
    if (!has_path) {
      problems.push(
        `${name} is security definer and does not set search_path = pg_catalog, public, app, pg_temp`,
      );
    }
    if (roles === undefined) problems.push(`${name} is security definer and is not in the tenancy map`);
    else if (roles.join() !== callers.join()) {
      problems.push(
        `${name} is for ${roles.join(', ')} in the map, and for ${callers.join(', ')} in the database`,
      );
    }
  }
  for (const name of listed.keys()) problems.push(`${name} is in the tenancy map and not in the database`);
  return problems;
}

/** Views, and the tables of the schema app: a view reads with its owner's rights unless it says otherwise. */
async function checkOtherRelations(client: pg.ClientBase): Promise<string[]> {
  const { rows } = await client.query<{ problem: string }>(`
    select format('%s is a view without security_invoker, so it passes every policy', c.oid::regclass) as problem
    from pg_class c
    where c.relnamespace in ('public'::regnamespace, 'app'::regnamespace) and c.relkind in ('v', 'm')
      and not coalesce(c.reloptions @> array['security_invoker=true'], false)
    union all
    select format('%s can be reached by %s', c.oid::regclass, pg_get_userbyid(a.grantee))
    from pg_class c, aclexplode(c.relacl) a
    where c.relnamespace = 'app'::regnamespace and c.relkind in ('r', 'p')
      and a.grantee not in (c.relowner, 'superseo_backup'::regrole)
      and not (c.relname = 'schema_migrations' and a.privilege_type = 'SELECT')`);
  return rows.map(({ problem }) => problem);
}

/** The column conventions of CLAUDE.md, for every table of the schema public. */
export async function checkConventions(client: pg.ClientBase): Promise<string[]> {
  const { rows } = await client.query<{ problem: string }>(`
    with tables as (
      select c.oid, c.relname::text as name from pg_class c
      where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p') and not c.relispartition
    ),
    columns as (
      select t.oid, t.name, a.attname::text as col, a.attnum, a.attnotnull, format_type(a.atttypid, a.atttypmod) as type,
        case when a.attgenerated = '' then pg_get_expr(d.adbin, d.adrelid) end as preset
      from tables t
      join pg_attribute a on a.attrelid = t.oid and a.attnum > 0 and not a.attisdropped
      left join pg_attrdef d on d.adrelid = t.oid and d.adnum = a.attnum
    ),
    keys as (
      select t.name, c.conname::text, c.contype, c.confrelid, c.confdeltype,
        array(select a.attname::text from unnest(c.conkey) with ordinality k (num, n)
          join pg_attribute a on a.attrelid = c.conrelid and a.attnum = k.num order by k.n) as cols,
        pg_get_constraintdef(c.oid) as def
      from tables t join pg_constraint c on c.conrelid = t.oid
    )
    select format('%s has no primary key', t.name) as problem from tables t
      where not exists (select from keys k where k.name = t.name and k.contype = 'p')
    union all
    select format('%s.created_at is not "timestamptz not null default app.now()"', t.name) from tables t
      where not exists (select from columns c where c.name = t.name and c.col = 'created_at' and c.attnotnull
        and c.type = 'timestamp with time zone' and c.preset = 'app.now()')
    union all
    select format('%s.updated_at is not "timestamptz not null default app.now()"', c.name) from columns c
      where c.col = 'updated_at' and not (c.attnotnull and c.type = 'timestamp with time zone' and c.preset is not distinct from 'app.now()')
    union all
    select format('%s.%s takes its default from another clock than app.now()', c.name, c.col) from columns c
      where c.preset ~* '(^|[^.a-z_])(now|clock_timestamp|statement_timestamp|transaction_timestamp)\\(|current_(date|time)|localtime'
    union all
    select format('%s.%s is %s: use timestamptz, date or time', c.name, c.col, c.type) from columns c
      where c.type like 'timestamp%without time zone%' or c.type like 'time%with time zone' and c.type not like 'timestamp%'
    union all
    select format('%s.%s is %s: use text, and jsonb', c.name, c.col, c.type) from columns c
      where c.type like 'character%' or c.type = 'json'
    union all
    select format('%s.%s is %s: money is a bigint', c.name, c.col, c.type) from columns c
      where c.col ~ '_(micros|cents)$' and c.type <> 'bigint'
    union all
    select format('%s.%s is %s: an id is a uuid', c.name, c.col, c.type) from columns c
      where c.col = 'id' and c.type <> 'uuid'
    union all
    select format('%s.state has no check of its values', c.name) from columns c
      where c.col = 'state' and not exists (
        select from keys k where k.name = c.name and k.contype = 'c' and k.cols = array['state'])
    union all
    select format('%s.org_id has no foreign key to organizations with on delete cascade', c.name) from columns c
      where c.col = 'org_id' and c.name <> 'organizations' and not exists (
        select from keys k where k.name = c.name and k.contype = 'f' and k.cols = array['org_id']
          and k.confrelid = to_regclass('public.organizations')
          -- The platform's own record about an organization may outlive it, and keeps its name.
          and (k.confdeltype = 'c' or k.confdeltype = 'n' and not exists (select from pg_policies p
            where p.schemaname = 'public' and p.tablename = c.name and p.qual like '%app.org_id()%')))
    union all
    select format('%s has no index that begins with org_id', c.name) from columns c
      where c.col = 'org_id' and not exists (
        select from pg_index i where i.indrelid = c.oid and i.indkey[0] = c.attnum 
          and (i.indpred is null or not c.attnotnull and pg_get_expr(i.indpred, i.indrelid) = '(org_id IS NOT NULL)'))
    union all
    -- A foreign key is checked past the policies, so without the organization in it a row could point at
    -- another customer's. Where org_id may be empty, a key without it stands beside the one with it, which
    -- is not checked for a platform row.
    select format('%s (%s) points at a customer''s table without org_id in the key', k.name, k.conname) from keys k
      where k.contype = 'f' and not 'org_id' = any(k.cols)
        and exists (select from columns c where c.name = k.name and c.col = 'org_id')
        and exists (select from columns c where c.oid = k.confrelid and c.col = 'org_id' and c.name <> 'organizations')
        and not exists (select from keys own where own.name = k.name and own.contype = 'f'
          and own.confrelid = k.confrelid and own.cols = array['org_id'] || k.cols)
    union all
    select format('%s (%s): a _via_login_id is a record of who asked, and has no foreign key', k.name, k.conname)
      from keys k where k.contype = 'f' and array_to_string(k.cols, ' ') like '%\\_via\\_login\\_id%'
    order by 1`);
  return rows.map(({ problem }) => problem);
}

/** The serving roles own nothing and pass no policy, whatever database they are asked about. */
export async function checkRoles(client: pg.ClientBase): Promise<string[]> {
  const { rows } = await client.query<{ name: string; is_super: boolean; bypasses: boolean; owns: number }>(
    `select r.rolname::text as name, r.rolsuper as is_super, r.rolbypassrls as bypasses,
      (select count(*)::int from pg_class c where c.relowner = r.oid) as owns
    from pg_roles r where r.rolname = any($1)`,
    [databaseRoles],
  );
  const problems: string[] = [];
  for (const role of databaseRoles) {
    const found = rows.find(({ name }) => name === role);
    if (found === undefined) {
      problems.push(`${role} does not exist`);
      continue;
    }
    if (found.is_super) problems.push(`${role} is a superuser`);
    if (role !== 'superseo_owner' && found.owns > 0) problems.push(`${role} owns ${found.owns} tables`);
    if (found.bypasses !== (role === 'superseo_owner' || role === 'superseo_backup')) {
      problems.push(`${role} ${found.bypasses ? 'passes' : 'does not pass'} the policies`);
    }
  }
  return problems;
}
