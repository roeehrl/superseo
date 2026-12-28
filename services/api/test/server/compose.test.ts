/** The composition root with a real database and Redis. */

import { testEnvironment, testKeys } from '@superseo/api/testing';
import { isBuiltContract, operation, unbuiltContract } from '@superseo/api-contract/ops';
import { loadConnectors, missingAdapters } from '@superseo/connectors';
import { createTestDatabase, type TestDatabase } from '@superseo/db/testing';
import { createTestClock, createTestIds } from '@superseo/testing';
import { createFakePorts } from '@superseo/testing/world';
import { Redis } from 'ioredis';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { z } from 'zod';
import { assemble, compose, groupLoaders, serve } from '../../src/compose.ts';
import { readConfig } from '../../src/config.ts';
import { type AnyHandler, unbuilt } from '../../src/declare.ts';
import { type Log, silentLog } from '../../src/log.ts';
import { createRouteTable, type GroupLoaders } from '../../src/pipeline/routes.ts';
import type { WholePorts } from '../../src/ports.ts';
import { definePlugin } from '../../src/wiring/define.ts';
import { missingPorts, refuseUnbuilt, unservedRoutes } from '../../src/wiring/load.ts';

let database: TestDatabase;
const redis = new Redis('redis://127.0.0.1:6379/0', { lazyConnect: true });
beforeAll(async () => {
  database = await createTestDatabase();
});
afterAll(async () => {
  redis.disconnect();
  await database.drop();
});

const config = (server: 'main' | 'admin', release = 'test') => {
  const files: Record<string, string> = {
    '/run/secrets/database_url': database.url,
    '/run/secrets/redis_url': 'redis://127.0.0.1:6379/0',
    '/run/secrets/master_key': testKeys.MASTER_KEY_FILE,
    '/run/secrets/pass_signing_key': testKeys.PASS_SIGNING_KEY_FILE,
  };
  const environment = {
    ...testEnvironment(server),
    RELEASE: release,
    DATABASE_URL_FILE: '/run/secrets/database_url',
    REDIS_URL_FILE: '/run/secrets/redis_url',
  };
  return readConfig(environment, (path) => files[path] ?? 'value');
};

const answersNothing = (async () => ({})) as unknown as AnyHandler;

/** The real route files with a stand-in for each operation that nobody has built, but for those named. */
async function wholeLoaders(server: 'main' | 'admin', still: readonly string[] = []): Promise<GroupLoaders> {
  const standIn = operation({ input: z.object({}), output: z.object({}) });
  return Object.fromEntries(
    Object.entries(await groupLoaders(server)).map(([name, load]) => [
      name,
      async () => {
        const { default: group } = await load();
        const contracts = { ...group.contracts };
        const handlers = { ...group.handlers };
        for (const [key, contract] of Object.entries(contracts)) {
          if (still.includes(key)) {
            contracts[key] = unbuiltContract;
            handlers[key] = unbuilt;
            continue;
          }
          if (!isBuiltContract(contract)) contracts[key] = standIn;
          if ('unbuilt' in (handlers[key] ?? {})) handlers[key] = answersNothing;
        }
        return { default: { ...group, contracts, handlers } };
      },
    ]),
  );
}

async function programOf(
  server: 'main' | 'admin',
  loaders: GroupLoaders,
  { release, log = silentLog }: { release?: string; log?: Log } = {},
) {
  const clock = createTestClock();
  const ids = createTestIds();
  const api = assemble({
    config: config(server, release),
    database: server === 'main' ? database.api : database.admin,
    redis,
    clock,
    ids,
    log,
    fetch,
    loaders,
    ports: createFakePorts({ clock, ids }).ports as WholePorts,
  });
  const everything = definePlugin({
    routes: unservedRoutes(server, []) as never,
    register: async () => {},
  });
  return { api, plugins: [everything], close: async () => {} };
}

const unbuiltOf = async (server: 'main' | 'admin') =>
  (await createRouteTable(server, await groupLoaders(server)).loadAll())
    .filter(({ contract, handler }) => 'unbuilt' in handler || !isBuiltContract(contract))
    .map(({ entry }) => entry.name);

describe.each(['main', 'admin'] as const)('the %s server', (server) => {
  test('starts whole, or says which part it misses', async () => {
    const adapters = server === 'main' ? missingAdapters(await loadConnectors()) : [];
    if (adapters.length > 0) {
      await expect(compose(config(server))).rejects.toThrow(adapters.join(', '));
      return;
    }
    const missing = missingPorts();
    if (missing.length > 0) {
      await expect(compose(config(server))).rejects.toThrow(missing[0]?.file);
      return;
    }
    const program = await compose(config(server));
    try {
      const unserved = unservedRoutes(
        server,
        program.plugins.map((plugin) => ({ plugin })),
      );
      const [first] = [...unserved, ...(await unbuiltOf(server))];
      if (first !== undefined) await expect(serve(program)).rejects.toThrow(first);
      else await (await serve(program)).close();
    } finally {
      await program.close();
    }
  });

  test('does not listen while an address of the design has nothing behind it', async () => {
    const program = await programOf(server, await wholeLoaders(server));
    await expect(serve({ ...program, plugins: [] })).rejects.toThrow('Nothing serves');
    const http = await serve(program);
    expect(http.hasRoute({ method: 'GET', url: '/healthz' })).toBe(true);
    await http.close();
  });

  test('does not listen while one operation is unbuilt, and names it', async () => {
    const name = server === 'main' ? 'settings.get' : 'switch.list';
    const loaders = await wholeLoaders(server, [name]);
    await expect(serve(await programOf(server, loaders))).rejects.toThrow(`the operations ${name}`);

    const said: unknown[] = [];
    const log: Log = { ...silentLog, warn: (fields) => said.push(fields) };
    const http = await serve(await programOf(server, loaders, { release: 'development', log }));
    expect(said).toEqual([{ unbuilt: [name] }]);
    await http.close();
  });
});

test('what is unbuilt stops a release, and is said on a developer’s machine', () => {
  const said: unknown[] = [];
  const log: Log = { ...silentLog, warn: (fields) => said.push(fields) };
  const refuse = (release: string, names: string[]) =>
    refuseUnbuilt({ config: config('main', release), log }, 'The worker', 'the job kinds', names);
  expect(() => refuse('1.2.3', ['a.b', 'c.d'])).toThrow('the job kinds a.b, c.d');
  expect(() => refuse('1.2.3', [])).not.toThrow();
  expect(said).toEqual([]);
  refuse('development', ['a.b']);
  expect(said).toEqual([{ unbuilt: ['a.b'] }]);
});
