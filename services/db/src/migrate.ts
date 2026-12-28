/**
 * The migrate program of chapter 25 section 7: plain SQL files, applied in the order of their names, each
 * in its own transaction, and never changed once applied.
 *
 * Markers, each on a line of its own in the comment at the top of a file:
 *   -- destructive           it drops or rewrites data. The deploy takes a backup first.
 *   -- no transaction        one statement that cannot run in a transaction: create index concurrently.
 *   -- run as: connection    it runs as the connecting user and not as superseo_owner. Only 0001 does.
 */
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type pg from 'pg';

export const migrationsDirectory = fileURLToPath(new URL('../migrations', import.meta.url));

export interface Migration {
  /** The file's name without .sql: 0010_tenancy. */
  name: string;
  sql: string;
  checksum: string;
  destructive: boolean;
  inTransaction: boolean;
  asOwner: boolean;
}

export interface ReadOptions {
  directory?: string;
  /**
   * Only the files whose names start with one of these: ['0001', '0010', '0030_products']. It is for the
   * scratch databases of someone who writes a migration while others write theirs. The environment
   * variable SUPERSEO_DB_ONLY gives the same list, with commas.
   */
  only?: readonly string[] | undefined;
}

export function onlyFromEnvironment(): string[] | undefined {
  const names = (process.env.SUPERSEO_DB_ONLY ?? '').split(',').map((name) => name.trim());
  const given = names.filter((name) => name !== '');
  return given.length > 0 ? given : undefined;
}

export function isSelected(name: string, only: readonly string[] | undefined): boolean {
  return only === undefined || only.some((start) => name.startsWith(start));
}

export function readMigrations({
  directory = migrationsDirectory,
  only = onlyFromEnvironment(),
}: ReadOptions = {}): Migration[] {
  const files = readdirSync(directory)
    .filter((file) => file.endsWith('.sql') && isSelected(file, only))
    .sort();
  const byNumber = new Map<string, string>();
  for (const file of files) {
    const number = /^(\d{4})_[a-z0-9_]+\.sql$/.exec(file)?.[1];
    if (number === undefined) throw new Error(`A migration is named NNNN_words.sql, not ${file}`);
    const other = byNumber.get(number);
    if (other !== undefined)
      throw new Error(`Two migrations have the number ${number}: ${other} and ${file}`);
    byNumber.set(number, file);
  }
  return files
    .map((file) => file.slice(0, -'.sql'.length))
    .map((name) => {
      const sql = readFileSync(`${directory}/${name}.sql`, 'utf8');
      const top = /^(?:--.*\n|\s*\n)*/.exec(sql)?.[0] ?? '';
      const marked = (marker: string) => top.split('\n').some((line) => line.trim() === `-- ${marker}`);
      return {
        name,
        sql,
        checksum: createHash('sha256').update(sql).digest('hex'),
        destructive: marked('destructive'),
        inTransaction: !marked('no transaction'),
        asOwner: !marked('run as: connection'),
      };
    });
}

/** One checksum for a list of migrations. A template database is named by it. */
export function checksumOf(migrations: readonly Migration[]): string {
  const hash = createHash('sha256');
  for (const { name, checksum } of migrations) hash.update(`${name}:${checksum}\n`);
  return hash.digest('hex');
}

/** What is still to be applied. Refuses a file that was changed, removed or put before an applied one. */
export async function pendingMigrations(
  client: pg.ClientBase,
  migrations: readonly Migration[],
): Promise<Migration[]> {
  const { rows: tables } = await client.query<{ found: boolean }>(
    `select to_regclass('app.schema_migrations') is not null as found`,
  );
  if (!tables[0]?.found) return [...migrations];
  const { rows: applied } = await client.query<{ name: string; checksum: string }>(
    'select name, checksum from app.schema_migrations order by name',
  );
  const byName = new Map(migrations.map((migration) => [migration.name, migration]));
  for (const { name, checksum } of applied) {
    const migration = byName.get(name);
    if (migration === undefined) throw new Error(`${name} was applied to this database and its file is gone`);
    if (migration.checksum !== checksum) {
      throw new Error(`${name} was changed after it was applied. Write a new migration instead`);
    }
  }
  const done = new Set(applied.map(({ name }) => name));
  const last = applied.at(-1)?.name ?? '';
  const pending = migrations.filter(({ name }) => !done.has(name));
  const late = pending.find(({ name }) => name < last);
  if (late !== undefined) throw new Error(`${late.name} comes before ${last}, which is applied already`);
  return pending;
}

const MIGRATE_LOCK = 7_260_112;

/** Applies what is pending and returns the names, in order. Two that run at once take turns. */
export async function migrate(client: pg.ClientBase, migrations: readonly Migration[]): Promise<string[]> {
  await client.query('select pg_advisory_lock($1)', [MIGRATE_LOCK]);
  try {
    const pending = await pendingMigrations(client, migrations);
    if (pending.length === 0) return [];
    await client.query(`
      create schema if not exists app;
      create table if not exists app.schema_migrations (
        name text primary key,
        checksum text not null,
        applied_at timestamptz not null default now()
      )`);
    for (const migration of pending) await apply(client, migration);
    return pending.map(({ name }) => name);
  } finally {
    await client.query('select pg_advisory_unlock($1)', [MIGRATE_LOCK]);
  }
}

async function apply(client: pg.ClientBase, migration: Migration): Promise<void> {
  const record = () =>
    client.query('insert into app.schema_migrations (name, checksum) values ($1, $2)', [
      migration.name,
      migration.checksum,
    ]);
  try {
    if (!migration.inTransaction) {
      // Outside a transaction the statement and its record are two steps, so the statement has to be one
      // that can be run again: create index concurrently if not exists.
      await client.query(`set lock_timeout = '5s'`);
      if (migration.asOwner) await client.query('set role superseo_owner');
      try {
        await client.query(migration.sql);
      } finally {
        await client.query('reset role');
        await client.query('reset lock_timeout');
      }
      await record();
      return;
    }
    await client.query('begin');
    await client.query(`set local lock_timeout = '5s'`);
    if (migration.asOwner) await client.query('set local role superseo_owner');
    await client.query(migration.sql);
    await client.query('reset role');
    await record();
    await client.query('commit');
  } catch (error) {
    if (migration.inTransaction) await client.query('rollback');
    throw new Error(`${migration.name}: ${describe(error, migration.sql)}`, { cause: error });
  }
}

/** The message of a database error, with the line of the file it points at. */
function describe(error: unknown, sql: string): string {
  if (!(error instanceof Error)) return String(error);
  const { position, where, hint } = error as Partial<pg.DatabaseError>;
  const line = position ? ` (line ${sql.slice(0, Number(position)).split('\n').length})` : '';
  return [`${error.message}${line}`, hint, where].filter(Boolean).join('\n');
}
