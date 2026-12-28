/**
 * Puts a dump, already decrypted, from standard input into a server of PostgreSQL, into the database that the address
 * names. When that database already exists, the dump is loaded into a side database first, verified, and swapped in by
 * renaming the old database aside so nothing is lost if the restore fails halfway. The roles have to be there: the
 * first `migrate` on an empty server makes them. It connects as the superuser.
 */
import { spawn } from 'node:child_process';
import { withClient } from '../../services/db/src/connection.ts';
import { connectionEnvironment } from './database.ts';

const oldPattern = /^[a-z0-9_]+_before_restore_[0-9]{8}t[0-9]{6}z$/;

function stamp(now: Date): string {
  return now
    .toISOString()
    .replace(/[-:]/g, '')
    .replace(/\.\d+Z$/, 'z')
    .toLowerCase();
}

function restoreStream(args: readonly string[], address: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn('pg_restore', args, {
      env: connectionEnvironment(address),
      stdio: ['inherit', 'inherit', 'inherit'],
    });
    child.once('error', reject);
    child.once('close', (code, signal) =>
      code === 0 ? resolve() : reject(new Error(`pg_restore ended with ${code ?? signal}`)),
    );
  });
}

async function ensureRoles(maintenance: URL): Promise<void> {
  await withClient(maintenance.href, async (client) => {
    const { rows } = await client.query<{ rolname: string }>(
      `select r.rolname from (values ('superseo_owner'), ('superseo_api'), ('superseo_admin'), ('superseo_system'),
        ('superseo_backup'), ('superseo_worker')) as wanted (name) join pg_roles r on r.rolname = wanted.name`,
    );
    if (rows.length !== 6)
      throw new Error('This server has not the roles of the platform. Run `migrate` first');
  });
}

/** Re-applies the database-level grants and worker stats role that `0001_base.sql` and `logins.ts` set, skipped when not using `--create`. */
async function applyDatabaseGrants(maintenance: URL, dbName: string): Promise<void> {
  await withClient(maintenance.href, async (client) => {
    const id = client.escapeIdentifier(dbName);
    await client.query(`revoke all on database ${id} from public`);
    await client.query(`grant connect, create, temporary on database ${id} to superseo_owner`);
    await client.query(
      `grant connect on database ${id} to superseo_api, superseo_admin, superseo_system, superseo_backup`,
    );
    await client.query(`grant connect, create on database ${id} to superseo_worker`);
    await client.query('grant pg_read_all_stats to superseo_worker');
  });
}

export async function load(
  address: string,
  options: { readonly now: Date; readonly print?: (line: string) => void },
): Promise<void> {
  const { now, print = () => {} } = options;
  const maintenance = new URL(address);
  const name = maintenance.pathname.slice(1);
  if (!/^[a-z0-9_]+$/.test(name)) throw new Error(`Not a valid database name: ${name}`);
  maintenance.pathname = '/postgres';
  await ensureRoles(maintenance);

  const exists = await withClient(maintenance.href, async (client) => {
    const { rows } = await client.query<{ present: boolean }>(
      'select exists (select 1 from pg_database where datname = $1) as present',
      [name],
    );
    return rows[0]?.present === true;
  });

  if (!exists) {
    // Fresh server with no live database yet: `--create` makes it with its grants and settings.
    await restoreStream(['--create', '--exit-on-error', '--dbname=postgres'], maintenance.href);
    await withClient(maintenance.href, (client) =>
      client.query('grant pg_read_all_stats to superseo_worker'),
    );
    await withClient(address, (client) => client.query('analyze'));
    return;
  }

  const side = `${name}_restoring`;
  const sideUrl = new URL(address);
  sideUrl.pathname = `/${side}`;
  await withClient(maintenance.href, async (client) => {
    await client.query(`drop database if exists ${client.escapeIdentifier(side)} with (force)`);
    await client.query(
      `create database ${client.escapeIdentifier(side)} with template template0 encoding 'UTF8' locale 'C.UTF-8'`,
    );
  });

  try {
    await restoreStream(['--exit-on-error', `--dbname=${side}`], sideUrl.href);
    await applyDatabaseGrants(maintenance, side);
    await withClient(sideUrl.href, async (client) => {
      const { rows: tableRows } = await client.query<{ found: boolean }>(
        `select to_regclass('app.schema_migrations') is not null as found`,
      );
      const count = tableRows[0]?.found
        ? Number(
            (await client.query<{ count: string }>('select count(*) as count from app.schema_migrations'))
              .rows[0]?.count ?? 0,
          )
        : 0;
      if (count === 0) {
        throw new Error('The restored dump has no applied migrations in app.schema_migrations');
      }
      await client.query('analyze');
    });
  } catch (error) {
    await withClient(maintenance.href, (client) =>
      client.query(`drop database if exists ${client.escapeIdentifier(side)} with (force)`),
    ).catch(() => {});
    throw error;
  }

  const kept = `${name}_before_restore_${stamp(now)}`;
  await withClient(maintenance.href, async (client) => {
    await client.query(
      `select pg_terminate_backend(pid) from pg_stat_activity where datname = any($1::text[]) and pid <> pg_backend_pid()`,
      [[name, side]],
    );
    await client.query(
      `alter database ${client.escapeIdentifier(name)} rename to ${client.escapeIdentifier(kept)}`,
    );
    try {
      await client.query(
        `alter database ${client.escapeIdentifier(side)} rename to ${client.escapeIdentifier(name)}`,
      );
    } catch (error) {
      await client
        .query(`alter database ${client.escapeIdentifier(kept)} rename to ${client.escapeIdentifier(name)}`)
        .catch(() => {});
      throw error;
    }
  });
  print(`Kept the previous database as ${kept}`);
}

export async function dropOldDatabase(address: string, dbName: string | undefined): Promise<void> {
  if (dbName === undefined || !oldPattern.test(dbName)) {
    throw new Error(`Refusing to drop database ${dbName ?? '(none)'}: not a kept restore backup`);
  }
  const maintenance = new URL(address);
  maintenance.pathname = '/postgres';
  await withClient(maintenance.href, (client) =>
    client.query(`drop database if exists ${client.escapeIdentifier(dbName)} with (force)`),
  );
}
