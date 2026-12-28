/**
 * The template that every test database is a copy of. It is built once for one content of the migrations
 * and named by their checksum. Any number of processes may ask for it at the same moment: one of them
 * builds it, under an advisory lock, and the others wait.
 *
 * Template names start superseo_tpl_, and copies superseo_test_. Nothing here touches another database.
 */
import type pg from 'pg';
import { NEW_DATABASE, withClient, withDatabase } from '../connection.ts';
import { checksumOf, type Migration, migrate } from '../migrate.ts';

const TEMPLATE_LOCK = 7_260_113;
const STALE_AFTER_MS = 3 * 60 * 60 * 1000;
/** Whether this process has looked for stale copies. Once is enough for one run of the tests. */
let tidied = false;

/** Makes `name` a copy of the template, and builds the template first when it does not exist. */
export async function copyTemplate(
  server: string,
  migrations: readonly Migration[],
  name: string,
): Promise<void> {
  // The "c" is the locale C.UTF-8 of NEW_DATABASE: a template of another locale is not taken for this one.
  const template = `superseo_tpl_c_${checksumOf(migrations).slice(0, 24)}`;
  await withClient(withDatabase(server, 'postgres'), async (client) => {
    for (;;) {
      // Copies are made side by side under the shared lock. Building and tidying take it alone.
      await client.query('select pg_advisory_lock_shared($1)', [TEMPLATE_LOCK]);
      try {
        if (await exists(client, template)) {
          await client.query(`create database "${name}" template "${template}"`);
          // A run that was killed leaves its copies behind, and the migrations may stay the same for days.
          if (!tidied) {
            tidied = true;
            await dropStale(client, 'superseo\\_test\\_%');
          }
          return;
        }
      } finally {
        await client.query('select pg_advisory_unlock_shared($1)', [TEMPLATE_LOCK]);
      }
      await client.query('select pg_advisory_lock($1)', [TEMPLATE_LOCK]);
      try {
        if (!(await exists(client, template))) await build(client, server, template, migrations);
      } finally {
        await client.query('select pg_advisory_unlock($1)', [TEMPLATE_LOCK]);
      }
    }
  });
}

async function build(
  client: pg.Client,
  server: string,
  template: string,
  migrations: readonly Migration[],
): Promise<void> {
  await dropStale(client);
  const unfinished = `${template}_new`;
  await client.query(`drop database if exists "${unfinished}" with (force)`);
  await client.query(`create database "${unfinished}" ${NEW_DATABASE}`);
  try {
    await withClient(withDatabase(server, unfinished), (inside) => migrate(inside, migrations));
  } catch (error) {
    await client.query(`drop database if exists "${unfinished}" with (force)`);
    throw error;
  }
  await client.query(`comment on database "${unfinished}" is '${stamp()}'`);
  await client.query(`alter database "${unfinished}" with allow_connections false`);
  await client.query(`alter database "${unfinished}" rename to "${template}"`);
}

/** Removes the templates of earlier migrations, and the copies of test runs that were killed. */
async function dropStale(client: pg.Client, only?: string): Promise<void> {
  const { rows } = await client.query<{ name: string; made: string | null }>(
    `
    select d.datname as name, shobj_description(d.oid, 'pg_database') as made
    from pg_database d
    where (d.datname like 'superseo\\_tpl\\_%' or d.datname like 'superseo\\_test\\_%')
      and ($1::text is null or d.datname like $1)
      and not exists (select from pg_stat_activity a where a.datid = d.oid)`,
    [only ?? null],
  );
  for (const { name, made } of rows) {
    // A copy with no stamp was made a moment ago, and is about to be stamped.
    if (made === null || !(Date.parse(made) < Date.now() - STALE_AFTER_MS)) continue;
    await client.query(`drop database if exists "${name}"`);
  }
}

/**
 * Written on each database as its comment, so that a stale one can be told by its age. This is the
 * machine's own time and not the test's clock: the age is that of a database on the machine.
 */
export const stamp = (): string => new Date().toISOString();

async function exists(client: pg.Client, name: string): Promise<boolean> {
  const { rowCount } = await client.query('select from pg_database where datname = $1', [name]);
  return rowCount === 1;
}
