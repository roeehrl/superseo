/**
 * Puts a dump, already decrypted, from standard input into a server of PostgreSQL, in place of the database that the
 * address names. The roles have to be there: the first `migrate` on an empty server makes them. It connects as the
 * superuser. The rehearsal and the real restore both do exactly this.
 */
import { spawn } from 'node:child_process';
import { withClient } from '../../services/db/src/connection.ts';
import { connectionEnvironment } from './database.ts';

export async function load(address: string): Promise<void> {
  const maintenance = new URL(address);
  const name = maintenance.pathname.slice(1);
  maintenance.pathname = '/postgres';
  await withClient(maintenance.href, async (client) => {
    const { rows } = await client.query<{ rolname: string }>(
      `select r.rolname from (values ('superseo_owner'), ('superseo_api'), ('superseo_admin'), ('superseo_system'),
        ('superseo_backup'), ('superseo_worker')) as wanted (name) join pg_roles r on r.rolname = wanted.name`,
    );
    if (rows.length !== 6)
      throw new Error('This server has not the roles of the platform. Run `migrate` first');
    await client.query(`drop database if exists ${client.escapeIdentifier(name)} with (force)`);
  });
  await new Promise<void>((resolve, reject) => {
    // `--create` makes the database again as it was, with who may connect to it.
    const child = spawn('pg_restore', ['--create', '--exit-on-error', '--dbname=postgres'], {
      env: connectionEnvironment(maintenance.href),
      stdio: ['inherit', 'inherit', 'inherit'],
    });
    child.once('error', reject);
    child.once('close', (code, signal) =>
      code === 0 ? resolve() : reject(new Error(`pg_restore ended with ${code ?? signal}`)),
    );
  });
  // A dump has no statistics, and without them the first queries are slow.
  await withClient(address, (client) => client.query('analyze'));
}
