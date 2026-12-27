/**
 * The seed: the rows that ship with a release (chapter 25 section 7). Each file in services/db/seed is
 * NN_words.ts and exports a Seed as default. The migrate program runs them all after the migrations, on
 * every deploy, so a seed has to be able to run again: it inserts what is missing and brings the rest up to
 * date (insert ... on conflict do update).
 */
import { existsSync, readdirSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import type { Clock } from '@superseo/api-contract/primitives';
import { Kysely, PostgresDialect } from 'kysely';
import { setCaller } from './caller.ts';
import type { Trx } from './database.ts';
import { createPool } from './pool.ts';
import type { DB } from './schema.generated.ts';

/** Runs as superseo_owner, which passes the policies: a seed names the organization of a row itself. */
export type Seed = (trx: Trx) => Promise<void>;

export const seedDirectory = fileURLToPath(new URL('../seed', import.meta.url));

/** Runs every seed, in the order of the names, in one transaction. Returns the names. */
export async function runSeeds(options: {
  connectionString: string;
  clock: Pick<Clock, 'now'>;
  directory?: string;
  /**
   * Skips the files whose number is this or higher. The tests of the API pass it to leave out the day-one
   * data (60 and up), whose rows would stand beside their own. A deploy never passes it.
   */
  before?: number;
}): Promise<string[]> {
  const directory = options.directory ?? seedDirectory;
  const before = options.before ?? Number.POSITIVE_INFINITY;
  const names = existsSync(directory)
    ? readdirSync(directory)
        .filter((file) => /^\d+_.+\.ts$/.test(file) && Number.parseInt(file, 10) < before)
        .sort()
    : [];
  const seeds: Seed[] = [];
  for (const name of names) {
    const module: { default: Seed } = await import(pathToFileURL(`${directory}/${name}`).href);
    seeds.push(module.default);
  }
  const pool = createPool({
    connectionString: options.connectionString,
    role: 'superseo_owner',
    maxConnections: 1,
  });
  const kysely = new Kysely<DB>({ dialect: new PostgresDialect({ pool }) });
  try {
    await kysely.transaction().execute(async (trx) => {
      await setCaller({ kind: 'job', app: 'admin' }, options.clock.now()).execute(trx);
      for (const seed of seeds) await seed(trx);
    });
  } finally {
    await kysely.destroy();
  }
  return names;
}
