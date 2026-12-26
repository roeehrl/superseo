import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { withClient } from '../src/connection.ts';
import { migrate, pendingMigrations, readMigrations } from '../src/migrate.ts';
import { runSeeds } from '../src/seed.ts';
import { createTestDatabase, type TestDatabase } from '../src/testing/index.ts';

// Whatever SUPERSEO_DB_ONLY says: every name begins with nothing.
const everything = [''];

let db: TestDatabase;
let directory: string;
const real = readMigrations({ only: ['0001', '0010'] });
const file = (name: string, sql: string) => writeFileSync(`${directory}/${name}`, sql);
const read = () => [...real, ...readMigrations({ directory, only: everything })];
const ask = (sql: string) => withClient(db.url, async (client) => (await client.query(sql)).rows);

beforeEach(async () => {
  directory = mkdtempSync(`${tmpdir()}/superseo-migrations-`);
  db = await createTestDatabase({ migrations: real });
});
afterEach(async () => {
  rmSync(directory, { recursive: true });
  await db?.drop();
});

describe('reading the files', () => {
  it('takes them in the order of their names, with their markers', () => {
    file('9002_second.sql', '-- What it does.\n-- destructive\n\ndrop table a;\n-- no transaction\n');
    file('9001_first.sql', '-- no transaction\nselect 1;');
    expect(readMigrations({ directory, only: everything })).toMatchObject([
      { name: '9001_first', destructive: false, inTransaction: false, asOwner: true },
      { name: '9002_second', destructive: true, inTransaction: true, asOwner: true },
    ]);
  });

  it('refuses a name it cannot order, and a number that is used twice', () => {
    file('9001_first.sql', '');
    file('9001_other.sql', '');
    expect(read).toThrow('have the number 9001');
    rmSync(`${directory}/9001_other.sql`);
    file('first.sql', '');
    expect(read).toThrow('NNNN_words.sql');
  });
});

describe('migrating', () => {
  it('applies each file once, as the owner of the tables', async () => {
    file('9001_first.sql', 'create table first (id uuid primary key);');
    const run = () => withClient(db.url, (client) => migrate(client, read()));
    expect(await run()).toEqual(['9001_first']);
    expect(await run()).toEqual([]);
    expect(await ask(`select tableowner from pg_tables where tablename = 'first'`)).toEqual([
      { tableowner: 'superseo_owner' },
    ]);
  });

  it('takes turns when two run at once', async () => {
    file('9001_first.sql', 'create table first (id uuid primary key);');
    const run = () => withClient(db.url, (client) => migrate(client, read()));
    const applied = await Promise.all([run(), run(), run()]);
    expect(applied.flat()).toEqual(['9001_first']);
  });

  it('undoes a file that fails, keeps the one before it, and says where', async () => {
    file('9001_first.sql', 'create table first (id uuid primary key);');
    file('9002_second.sql', 'create table second (id uuid);\ninsert into nowhere values (1);');
    await expect(withClient(db.url, (client) => migrate(client, read()))).rejects.toThrow(
      '9002_second: relation "nowhere" does not exist (line 2)',
    );
    expect(
      await ask(`select to_regclass('first')::text as first, to_regclass('second')::text as second`),
    ).toEqual([{ first: 'first', second: null }]);
  });

  it('runs a file marked "no transaction" outside one', async () => {
    file(
      '9001_index.sql',
      '-- no transaction\ncreate index concurrently if not exists by_name on organizations (name);',
    );
    await withClient(db.url, (client) => migrate(client, read()));
    expect(await ask(`select indexname from pg_indexes where indexname = 'by_name'`)).toHaveLength(1);
  });

  it('refuses a file that was changed, removed, or put before an applied one', async () => {
    file('9002_second.sql', 'select 2;');
    await withClient(db.url, (client) => migrate(client, read()));
    const pending = () => withClient(db.url, (client) => pendingMigrations(client, read()));
    expect(await pending()).toEqual([]);

    file('9001_first.sql', 'select 1;');
    await expect(pending()).rejects.toThrow('9001_first comes before 9002_second');
    rmSync(`${directory}/9001_first.sql`);

    file('9002_second.sql', 'select 3;');
    await expect(pending()).rejects.toThrow('9002_second was changed after it was applied');
    rmSync(`${directory}/9002_second.sql`);
    await expect(pending()).rejects.toThrow('its file is gone');
  });
});

describe('the seed', () => {
  it('runs every file in order, again and again, in one transaction', async () => {
    const seed = (value: string, sets: string) => `
      export default async (trx) => {
        await trx.insertInto('organizations')
          .values({ id: '00000000-0000-4000-8000-000000000001', name: '${value}' })
          .onConflict((c) => c.column('id').doUpdateSet({ name: '${sets}' })).execute();
      };`;
    file('01_one.ts', seed('one', 'one again'));
    file('02_two.ts', seed('two', 'two'));
    const clock = { now: () => new Date('2027-01-12T09:00:00Z') };
    for (const _ of [1, 2]) {
      expect(await runSeeds({ connectionString: db.url, clock, directory })).toEqual([
        '01_one.ts',
        '02_two.ts',
      ]);
    }
    expect(await ask('select name, created_at from organizations')).toEqual([
      { name: 'two', created_at: new Date('2027-01-12T09:00:00Z') },
    ]);
  });
});
