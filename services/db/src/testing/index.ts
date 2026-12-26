/**
 * A real PostgreSQL database for one test file.
 *
 *   let db: TestDatabase;
 *   beforeAll(async () => { db = await createTestDatabase(); });
 *   afterAll(() => db.drop());
 *
 * Any number of files and processes can do this at once: each has a copy of its own.
 */
import { randomBytes } from 'node:crypto';
import { type Clock, SAMPLE_NOW } from '@superseo/api-contract/primitives';
import type pg from 'pg';
import { testServerUrl, withClient, withDatabase } from '../connection.ts';
import { createDatabase, type Database } from '../database.ts';
import { type Migration, readMigrations } from '../migrate.ts';
import { createPool, type DatabaseRole } from '../pool.ts';
import { copyTemplate, stamp } from './template.ts';

export interface TestDatabaseOptions {
  /** The clock of the test. Without one the database stands still at the moment of the sample organization. */
  clock?: Pick<Clock, 'now'>;
  /** Other migrations than those of services/db/migrations. */
  migrations?: readonly Migration[];
}

export interface TestDatabase {
  readonly name: string;
  /** For a program that connects by itself. It connects as the development superuser: add a role. */
  readonly url: string;
  /** The database as the main app and the worker see it. */
  readonly api: Database;
  /** The database as the admin app sees it. */
  readonly admin: Database;
  /** The database as the platform's own jobs see it. */
  readonly system: Database;
  /** Passes every policy. For arranging a test and for looking at what it left, never for the code under test. */
  readonly owner: Database;
  /** Plain connections as one role, with no caller set. The pool is closed by drop. */
  pool(role: DatabaseRole): pg.Pool;
  /** Closes every connection made here and removes the database. */
  drop(): Promise<void>;
}

const sampleClock: Pick<Clock, 'now'> = { now: () => new Date(SAMPLE_NOW) };

export async function createTestDatabase(options: TestDatabaseOptions = {}): Promise<TestDatabase> {
  const server = testServerUrl();
  const name = `superseo_test_${process.pid}_${randomBytes(6).toString('hex')}`;
  const migrations = options.migrations ?? readMigrations();
  await copyTemplate(server, migrations, name);
  const postgres = withDatabase(server, 'postgres');
  await withClient(postgres, (client) => client.query(`comment on database "${name}" is '${stamp()}'`));

  const url = withDatabase(server, name);
  const clock = options.clock ?? sampleClock;
  const databases = new Map<DatabaseRole, Database>();
  const pools = new Map<DatabaseRole, pg.Pool>();
  const database = (role: DatabaseRole): Database => {
    let made = databases.get(role);
    if (made === undefined) {
      made = createDatabase({ connectionString: url, role, clock, maxConnections: 5 });
      databases.set(role, made);
    }
    return made;
  };

  return {
    name,
    url,
    get api() {
      return database('superseo_api');
    },
    get admin() {
      return database('superseo_admin');
    },
    get system() {
      return database('superseo_system');
    },
    get owner() {
      return database('superseo_owner');
    },
    pool(role) {
      let made = pools.get(role);
      if (made === undefined) {
        made = createPool({ connectionString: url, role, maxConnections: 5 });
        pools.set(role, made);
      }
      return made;
    },
    async drop() {
      await Promise.all([...databases.values()].map((made) => made.close()));
      await Promise.all([...pools.values()].map((made) => made.end()));
      await withClient(postgres, (client) => client.query(`drop database if exists "${name}" with (force)`));
    },
  };
}
