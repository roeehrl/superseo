#!/usr/bin/env node
/**
 * The migrate program (chapter 25 section 7), and what a developer needs beside it.
 *
 *   superseo-db migrate             apply what is pending, prepare the queue, then run the seed
 *   superseo-db status              list what is pending. JSON, for the deploy script
 *   superseo-db seed                run the seed alone
 *   superseo-db passwords           set the passwords of the five roles from ROLE_PASSWORDS_FILE, a JSON
 *                                   object of role to password
 *   superseo-db scratch <name>      make scratch_<name> on the development server, migrated and seeded, and
 *                                   print its address. One that exists already is made anew
 *   superseo-db scratch-drop <name> remove it
 *
 * The first four take the database from DATABASE_URL_FILE or DATABASE_URL.
 */
import { readFileSync } from 'node:fs';
import { systemClock } from '@superseo/api-contract/primitives';
import { Logger } from 'graphile-worker';
import pg from 'pg';
import { databaseUrl, NEW_DATABASE, testServerUrl, withClient, withDatabase } from './connection.ts';
import { migrate, pendingMigrations, readMigrations } from './migrate.ts';
import { type DatabaseRole, databaseRoles } from './pool.ts';
import { prepareQueue } from './queue.ts';
import { runSeeds } from './seed.ts';

/** The queue's own lines say nothing to whoever runs this. A failure is thrown. */
const quiet = new Logger(() => () => undefined);
const print = (line: string) => process.stdout.write(`${line}\n`);

async function migrateAndSeed(url: string): Promise<string[]> {
  const applied = await withClient(url, (client) => migrate(client, readMigrations()));
  const pool = new pg.Pool({ connectionString: url, max: 2 });
  // A broken connection fails the query that uses it, and is told there.
  pool.on('error', () => undefined);
  pool.on('connect', (client) => client.on('error', () => undefined));
  await prepareQueue(pool, quiet).finally(() => pool.end());
  await runSeeds({ connectionString: url, clock: systemClock });
  return applied;
}

async function setPasswords(url: string): Promise<void> {
  const file = process.env.ROLE_PASSWORDS_FILE;
  if (!file) throw new Error('Set ROLE_PASSWORDS_FILE');
  const passwords: Partial<Record<DatabaseRole, unknown>> = JSON.parse(readFileSync(file, 'utf8'));
  await withClient(url, async (client) => {
    for (const role of databaseRoles) {
      const password = passwords[role];
      if (typeof password !== 'string' || password.length < 20) {
        throw new Error(`${file} needs a password of 20 characters or more for ${role}`);
      }
      await client.query(`alter role ${role} password ${client.escapeLiteral(password)}`);
    }
  });
}

function scratchName(given: string | undefined): string {
  const name = given?.replace(/^scratch_/, '');
  if (!name || !/^[a-z0-9_]{1,50}$/.test(name)) {
    throw new Error('Give the scratch database a name of small letters, digits and _');
  }
  return `scratch_${name}`;
}

async function dropScratch(name: string): Promise<void> {
  await withClient(withDatabase(testServerUrl(), 'postgres'), (client) =>
    client.query(`drop database if exists "${name}" with (force)`),
  );
}

const commands: Record<string, (argument: string | undefined) => Promise<void>> = {
  async migrate() {
    const applied = await migrateAndSeed(databaseUrl());
    print(applied.length > 0 ? `Applied ${applied.join(', ')}` : 'Nothing was pending');
  },
  async status() {
    const pending = await withClient(databaseUrl(), (client) => pendingMigrations(client, readMigrations()));
    print(JSON.stringify({ pending: pending.map(({ name, destructive }) => ({ name, destructive })) }));
  },
  async seed() {
    print(
      `Ran ${(await runSeeds({ connectionString: databaseUrl(), clock: systemClock })).length} seed files`,
    );
  },
  async passwords() {
    await setPasswords(databaseUrl());
  },
  async scratch(argument) {
    const name = scratchName(argument);
    await dropScratch(name);
    await withClient(withDatabase(testServerUrl(), 'postgres'), (client) =>
      client.query(`create database "${name}" ${NEW_DATABASE}`),
    );
    const url = withDatabase(testServerUrl(), name);
    await migrateAndSeed(url);
    print(url);
  },
  async 'scratch-drop'(argument) {
    await dropScratch(scratchName(argument));
  },
};

const [command = '', argument] = process.argv.slice(2).filter((word) => word !== '--');
const run = commands[command];
if (run === undefined) {
  process.stderr.write(`Usage: superseo-db ${Object.keys(commands).join(' | ')}\n`);
  process.exitCode = 2;
} else {
  await run(argument).catch((error: unknown) => {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 1;
  });
}
