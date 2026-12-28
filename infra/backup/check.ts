/**
 * Steps 3 to 6 of the restore drill (chapter 25 section 8): whether a restored database is the one that was backed up,
 * is still closed, opens with the master key, and has the logs that were hashed on their day.
 */

import { decrypt } from '../../services/api/src/domain/secrets/envelope.ts';
import { type MasterKeys, readMasterKeys } from '../../services/api/src/domain/secrets/keys.ts';
import { orgKeyPlace } from '../../services/api/src/domain/secrets/organization.ts';
import { platformKeyPlace } from '../../services/api/src/domain/secrets/platform.ts';
import { withClient } from '../../services/db/src/connection.ts';
import { readMigrations } from '../../services/db/src/migrate.ts';
import { checkRoles, checkTenancy } from '../../services/db/src/testing/schema-check.ts';
import { loadTenancyMap } from '../../services/db/tenancy-map.ts';
import { type Client, readFacts } from './database.ts';
import type { Manifest } from './manifest.ts';

export interface Step {
  readonly step: string;
  /** Null: there is nothing yet to try it with, and that is no failure. */
  readonly passed: boolean | null;
  readonly found: string;
}

/** What the job `audit.hash_day` wrote. */
export interface LogHashes {
  readonly day: string;
  readonly logs: readonly { readonly log: string; readonly rows: number; readonly sha256: string }[];
}

const few = (problems: readonly string[]): string =>
  problems.length <= 5
    ? problems.join('; ')
    : `${problems.slice(0, 5).join('; ')}; and ${problems.length - 5} more`;

async function sameAsManifest(client: Client, manifest: Manifest): Promise<Step> {
  const found = await readFacts(client);
  const problems: string[] = [];
  if (found.migration !== manifest.migration || found.migrations !== manifest.migrations) {
    problems.push(`the newest migration is ${found.migration} and not ${manifest.migration}`);
  }
  if (JSON.stringify(found.last_event) !== JSON.stringify(manifest.last_event)) {
    problems.push('the newest event is another one');
  }
  for (const name of new Set([...Object.keys(manifest.rows), ...Object.keys(found.rows)])) {
    const [was, is] = [manifest.rows[name], found.rows[name]];
    if (was !== is) problems.push(`${name} has ${is ?? 'no'} rows and not ${was ?? 'none'}`);
  }
  const count = Object.values(found.rows).reduce((sum, rows) => sum + rows, 0);
  return {
    step: 'The migration number and the row counts are those of the manifest',
    passed: problems.length === 0,
    found:
      problems.length === 0
        ? `${found.migration}, ${Object.keys(found.rows).length} tables, ${count} rows`
        : few(problems),
  };
}

async function policies(client: Client, manifest: Manifest): Promise<Step> {
  const step = 'Every table of the table-to-shape map has its policy, forced';
  // The map is that of the release that runs this. A database from before one of its migrations has less.
  const newest = readMigrations().at(-1)?.name ?? '';
  if (newest !== manifest.migration) {
    return {
      step,
      passed: false,
      found: `This image knows the schema up to ${newest}. Take the image of release ${manifest.release}`,
    };
  }
  const map = await loadTenancyMap();
  const found = [...(await checkTenancy(client, map)), ...(await checkRoles(client))];
  // The queue's own functions are made when the worker starts (services/db/src/queue.ts), so no migration has them and
  // the map, which is that of the migrations, does not name them.
  const problems = found.filter(
    (problem) => !/^app\.queue_(?:job|sweep_job|wake|rows|retry|cancel)\(/.test(problem),
  );
  return {
    step,
    passed: problems.length === 0,
    found: problems.length === 0 ? `${Object.keys(map.tables).length} tables` : few(problems),
  };
}

async function opensWithMasterKey(client: Client, text: string): Promise<Step> {
  const step = 'The master key opens the secrets in it';
  let keys: MasterKeys;
  try {
    keys = readMasterKeys(text);
  } catch (error) {
    return { step, passed: false, found: (error as Error).message };
  }
  interface Held {
    readonly place: string;
    readonly wrapped: Buffer;
    readonly by: string;
    /** One value that the data key encrypts, with where it is. */
    readonly value: Buffer | null;
    readonly value_place: string | null;
  }
  const { rows: organizations } = await client.query<{
    org_id: string;
    wrapped_key: Buffer;
    master_key_id: string;
    id: string | null;
    ciphertext: Buffer | null;
  }>(`select k.org_id, k.wrapped_key, k.master_key_id, s.id, s.ciphertext from public.org_keys k
    left join lateral (select id, ciphertext from public.connection_secrets c where c.org_id = k.org_id limit 1) s on true`);
  const { rows: platform } = await client.query<{
    source: 'provider_keys' | 'provider_apps';
    id: string;
    wrapped_key: Buffer;
    master_key_id: string;
    ciphertext: Buffer;
  }>(`select 'provider_keys' as source, id, wrapped_key, master_key_id, ciphertext from public.provider_keys
    union all select 'provider_apps', id, wrapped_key, master_key_id, ciphertext from public.provider_apps
    where ciphertext is not null`);
  const held: Held[] = [
    ...organizations.map((row) => ({
      place: orgKeyPlace(row.org_id),
      wrapped: row.wrapped_key,
      by: row.master_key_id,
      value: row.ciphertext,
      value_place: row.id === null ? null : `connection_secrets ${row.id} of ${row.org_id}`,
    })),
    ...platform.map((row) => ({
      place: platformKeyPlace(row.source, row.id),
      wrapped: row.wrapped_key,
      by: row.master_key_id,
      value: row.ciphertext,
      value_place: `${row.source} ${row.id}`,
    })),
  ];
  if (held.length === 0) return { step, passed: null, found: 'No secret is in it yet' };
  const problems: string[] = [];
  let values = 0;
  for (const { place, wrapped, by, value, value_place } of held) {
    try {
      const key = decrypt(keys.byId(by).key, place, wrapped);
      if (value !== null && value_place !== null) {
        // Opened, and dropped at once.
        decrypt(key, value_place, value).fill(0);
        values += 1;
      }
      key.fill(0);
    } catch (error) {
      problems.push((error as Error).message);
    }
  }
  return {
    step,
    passed: problems.length === 0,
    found: problems.length === 0 ? `${held.length} data keys and ${values} secrets open` : few(problems),
  };
}

async function sameLogs(client: Client, hashes: LogHashes | null): Promise<Step> {
  const step = 'The logs of the newest day are as they were hashed that night';
  if (hashes === null) return { step, passed: null, found: 'No day was hashed yet' };
  const problems: string[] = [];
  for (const { log, rows: count, sha256 } of hashes.logs) {
    const { rows } = await client.query<{ row_count: string; hash: string }>(
      'select row_count, hash from app.log_day_hash($1, $2::date)',
      [log, hashes.day],
    );
    if (Number(rows[0]?.row_count) !== count || rows[0]?.hash !== sha256) {
      problems.push(`${log} has ${rows[0]?.row_count ?? 'no'} rows of ${count}, or a row was changed`);
    }
  }
  return {
    step,
    passed: problems.length === 0,
    found: problems.length === 0 ? `${hashes.day}, ${hashes.logs.length} logs` : few(problems),
  };
}

export const checkMasterKey = (address: string, masterKey: string): Promise<Step> =>
  withClient(address, (client) => opensWithMasterKey(client, masterKey));

export const checkRestored = (
  address: string,
  with_: { readonly manifest: Manifest; readonly masterKey: string; readonly hashes: LogHashes | null },
): Promise<Step[]> =>
  withClient(address, async (client) => {
    const steps: Step[] = [await sameAsManifest(client, with_.manifest)];
    await client.query('reset search_path');
    steps.push(await policies(client, with_.manifest));
    steps.push(await opensWithMasterKey(client, with_.masterKey));
    steps.push(await sameLogs(client, with_.hashes));
    return steps;
  });
