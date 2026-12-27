/** What a backup and its check read of a database, as whoever they are connected as. */
import type { withClient } from '../../services/db/src/connection.ts';
import type { Manifest } from './manifest.ts';

/** The driver is a package of services/db, so its type is taken from there. */
export type Client = Parameters<Parameters<typeof withClient>[1]>[0];

export type Facts = Pick<Manifest, 'migration' | 'migrations' | 'last_event' | 'rows'>;

/** Everything a dump holds. A partitioned table is counted once, as a whole. */
const tables = `
  select c.oid::regclass::text as name from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where c.relkind in ('r', 'p') and not c.relispartition and n.nspname in ('public', 'app', 'graphile_worker')
  order by 1`;

export async function readFacts(client: Client): Promise<Facts> {
  // The names are written the same in the backup and in its check, whatever the user's own search path is.
  await client.query('set search_path = pg_catalog');
  const { rows: done } = await client.query<{ newest: string | null; count: string }>(
    'select max(name) as newest, count(*) as count from app.schema_migrations',
  );
  const { rows: events } = await client.query<{ number: string; at: Date }>(
    'select number::text as number, at from public.events order by at desc, number desc limit 1',
  );
  const { rows: names } = await client.query<{ name: string }>(tables);
  const rows: Record<string, number> = {};
  for (const { name } of names) {
    // The name comes from the catalog, quoted where it has to be.
    const { rows: counted } = await client.query<{ count: string }>(`select count(*) as count from ${name}`);
    rows[name] = Number(counted[0]?.count);
  }
  const [event] = events;
  return {
    migration: done[0]?.newest ?? '',
    migrations: Number(done[0]?.count ?? 0),
    last_event: event === undefined ? null : { number: event.number, at: event.at.toISOString() },
    rows,
  };
}

/** The address in the form that the programs of PostgreSQL read, so that no password is in a list of programs. */
export function connectionEnvironment(address: string): NodeJS.ProcessEnv {
  const url = new URL(address);
  return {
    PATH: process.env.PATH,
    PGHOST: url.hostname,
    PGPORT: url.port || '5432',
    PGUSER: decodeURIComponent(url.username),
    PGPASSWORD: decodeURIComponent(url.password),
    PGDATABASE: url.pathname.slice(1),
    PGAPPNAME: 'superseo backup',
  };
}
