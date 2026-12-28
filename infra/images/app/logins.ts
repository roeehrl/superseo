/**
 * Who may sign in to the database (24 section 2, 25 section 5). The second half of `migrate`, after the schema.
 *
 * Each program has an address of its own, in a file of its own, and the password in that address is the one its role
 * gets here. So a password is changed by changing the file and running `migrate`. `superseo_owner` and
 * `superseo_system` get none: nobody signs in as them.
 *
 * The worker signs in as `superseo_worker`. It works as three of the roles in turn, holds `pg_read_all_stats` so its
 * monitoring sees open transactions of other sessions, and owns the queue, whose schema and functions it brings up to
 * date at each start (services/db/src/queue.ts). It is no superuser and passes no policy.
 */
import { readFileSync } from 'node:fs';
import { databaseUrl, withClient } from '../../../services/db/src/connection.ts';

/** The variable that names the file, and the user that its address has to have. */
const logins = {
  DATABASE_URL_API_FILE: 'superseo_api',
  DATABASE_URL_ADMIN_FILE: 'superseo_admin',
  DATABASE_URL_WORKER_FILE: 'superseo_worker',
  DATABASE_URL_BACKUP_FILE: 'superseo_backup',
} as const;

const problems: string[] = [];
const passwords = new Map<string, string>();
for (const [variable, user] of Object.entries(logins)) {
  const path = process.env[variable];
  if (path === undefined) {
    problems.push(`${variable}: missing`);
    continue;
  }
  const url = URL.parse(readFileSync(path, 'utf8').trim());
  const password = decodeURIComponent(url?.password ?? '');
  if (url?.username !== user)
    problems.push(`${variable}: the address in ${path} has to be for the user ${user}`);
  else if (password.length < 20)
    problems.push(`${variable}: the password in ${path} is shorter than 20 characters`);
  else passwords.set(user, password);
}
if (problems.length > 0) {
  process.stderr.write(`${problems.join('\n')}\n`);
  process.exit(1);
}

const worker = `
do $$
begin
  if not exists (select from pg_roles where rolname = 'superseo_worker') then
    create role superseo_worker login nosuperuser nocreatedb nocreaterole nobypassrls;
  end if;
  execute format('grant connect, create on database %I to superseo_worker', current_database());
end
$$;
grant superseo_api, superseo_admin, superseo_system to superseo_worker;
grant pg_read_all_stats to superseo_worker;
grant usage, create on schema app to superseo_worker;

-- What a run of migrate made in the queue belongs to whoever ran it. It is the worker's.
alter schema graphile_worker owner to superseo_worker;
do $$
declare
  thing record;
begin
  for thing in
    select format('alter %s %s owner to superseo_worker',
      case relkind when 'S' then 'sequence' when 'v' then 'view' when 'm' then 'materialized view' else 'table' end,
      c.oid::regclass) as command
    from pg_class c
    where relnamespace = 'graphile_worker'::regnamespace and relkind in ('r', 'p', 'v', 'm', 'S')
      and relowner <> 'superseo_worker'::regrole
      -- A sequence of an identity column follows its table.
      and not exists (select from pg_depend d where d.objid = c.oid and d.deptype in ('a', 'i') and relkind = 'S')
    union all
    select format('alter routine %s owner to superseo_worker', p.oid::regprocedure)
    from pg_proc p
    where proowner <> 'superseo_worker'::regrole and (pronamespace = 'graphile_worker'::regnamespace
      or pronamespace = 'app'::regnamespace and proname in ('queue_job', 'queue_sweep_job', 'queue_wake', 'queue_rows', 'queue_retry', 'queue_cancel'))
    union all
    select format('alter type %s owner to superseo_worker', t.oid::regtype)
    from pg_type t
    where typnamespace = 'graphile_worker'::regnamespace and typowner <> 'superseo_worker'::regrole
      and typelem = 0 and (typrelid = 0 or (select relkind from pg_class where oid = typrelid) = 'c')
  loop
    execute thing.command;
  end loop;
end
$$;

-- The backup reads the queue too: what was promised and has not been done yet is in it.
grant usage on schema graphile_worker to superseo_backup;
grant select on all tables in schema graphile_worker to superseo_backup;
grant select on all sequences in schema graphile_worker to superseo_backup;
alter default privileges for role superseo_worker in schema graphile_worker grant select on tables to superseo_backup;
alter default privileges for role superseo_worker in schema graphile_worker grant select on sequences to superseo_backup;`;

await withClient(databaseUrl(), async (client) => {
  await client.query('begin');
  await client.query(worker);
  // A statement that fails is written to the server's log. One with a password in it is not.
  await client.query('set local log_min_error_statement = panic');
  await client.query('set local log_statement = none');
  await client.query("set local password_encryption = 'scram-sha-256'");
  for (const [user, password] of passwords) {
    // Only superseo_backup receives REPLICATION so direct `backup base-make` can run pg_basebackup.
    const privilege = user === 'superseo_backup' ? 'login replication' : 'login';
    await client.query(`alter role ${user} ${privilege} password ${client.escapeLiteral(password)}`);
  }
  await client.query('commit');
});
process.stdout.write(`These may sign in: ${[...passwords.keys()].join(', ')}\n`);
