/** The composition root of the real worker, with a real database and Redis: whole, or it does not start. */
import { testEnvironment } from '@superseo/api/testing';
import { jobs } from '@superseo/api-contract/manifest/jobs';
import { loadConnectors, missingAdapters } from '@superseo/connectors';
import { createTestDatabase, type TestDatabase } from '@superseo/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { compose } from '../src/compose.ts';
import { readWorkerConfig } from '../src/config.ts';
import { loadJobs, missingKinds } from '../src/registry.ts';
import { workerEnvironment } from '../src/testing.ts';

let database: TestDatabase;
beforeAll(async () => {
  database = await createTestDatabase();
});
afterAll(() => database.drop());

function config(release: string) {
  const { ROUTE_TABLE: _, ...main } = testEnvironment('main');
  const environment = workerEnvironment({ ...main, RELEASE: release, LOG_LEVEL: 'error' });
  const texts: Record<string, string> = {
    [environment.DATABASE_URL_FILE ?? '']: database.url,
    [environment.REDIS_URL_FILE ?? '']: 'redis://127.0.0.1:6379/0',
    [environment.MASTER_KEY_FILE ?? '']: Buffer.alloc(32, 'a').toString('base64'),
    [environment.PASS_SIGNING_KEY_FILE ?? '']: Buffer.alloc(32, 'b').toString('base64'),
    [environment.R2_KEY_FILE ?? '']: '{"access_key_id":"test","secret_access_key":"test"}',
    [environment.HEARTBEAT_URL_FILE ?? '']: 'https://checker.example/address',
  };
  return readWorkerConfig(environment, (path) => texts[path] ?? 'value');
}

describe('a worker', () => {
  it('knows which kinds of the manifest it cannot run', async () => {
    const definitions = new Map(await loadJobs());
    expect(missingKinds(new Map())).toEqual(jobs.map(({ key }) => key));
    const before = missingKinds(definitions);
    expect(before).not.toContain('sweep.timers');
    definitions.delete('sweep.timers');
    expect(missingKinds(definitions)).toEqual(expect.arrayContaining([...before, 'sweep.timers']));
  });

  it('of a release starts whole, or names what nobody has built', async () => {
    const kinds = missingKinds(await loadJobs());
    const adapters = missingAdapters(await loadConnectors());
    const [missing] = [kinds, adapters].filter((names) => names.length > 0);
    if (missing === undefined) await (await compose(config('1.2.3'))).close();
    else await expect(compose(config('1.2.3'))).rejects.toThrow(missing.join(', '));
  });

  it('of a developer starts without them', async () => {
    const { worker, close } = await compose(config('development'));
    expect([...worker.definitions.keys()]).toEqual([...(await loadJobs()).keys()]);
    await close();
  });
});
