/**
 * The client of the last release against the servers of this commit (chapter 26 section 4, "Old client, new API"). A
 * phone app that was not updated and a page that is still open are that client.
 *
 * OLD_CLIENT is the folder of the last release, installed: run.sh makes it. The client, the list of reads and the
 * contracts come from there, and the servers and their database from here. It is JavaScript because its types would
 * bring two whole APIs into `tsc -p scripts`.
 */
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { sessionOf } from '../../../packages/testing/src/world/index.ts';
import { sessionCookie } from '../../../services/api/src/server/security.ts';
import { createTestApp, people, staff } from '../../../services/api/src/testing.ts';
import { prepareQueue } from '../../../services/db/src/queue.ts';
import { createIds, realFaults } from './ids.ts';

const { Pool } = createRequire(new URL('../../../services/db/src/queue.ts', import.meta.url))('pg');
const old = process.env.OLD_CLIENT;
if (!old) throw new Error('OLD_CLIENT names no folder. Run: bash scripts/ci/old-client/run.sh');
const from = (path) => import(/* @vite-ignore */ join(old, path));
const { createApiClient, ApiFault } = await from('packages/api-client/src/index.ts');
const { mainOperations, adminOperations } = await from('packages/api-contract/src/registry/index.ts');
const { contractsOf } = await from('packages/api-contract/src/openapi.ts');
const operations = { main: mainOperations, admin: adminOperations };

let app;
const clients = {};
beforeAll(async () => {
  app = await createTestApp();
  // The queue has tables of its own, which the worker makes when it starts.
  const pool = new Pool({ connectionString: app.database.url, max: 1 });
  await prepareQueue(pool);
  await pool.end();
  const clientOf = (server, identity) =>
    createApiClient({
      server,
      baseUrl: app[server].api.config.apiOrigin,
      fetch: async (url, init = {}) => {
        const { pathname, search } = new URL(String(url));
        const { payload, statusCode, headers } = await app[server].http.inject({
          method: init.method ?? 'GET',
          url: `${pathname}${search}`,
          headers: {
            ...init.headers,
            cookie: `${sessionCookie(server)}=${sessionOf(identity)}`,
            origin: app[server].api.config.appOrigin,
          },
          ...(init.body == null ? {} : { payload: String(init.body) }),
        });
        return new Response(payload, {
          status: statusCode,
          headers: { 'x-request-id': String(headers['x-request-id']) },
        });
      },
    });
  clients.main = clientOf('main', people.dana.identityId);
  clients.viewer = clientOf('main', people.sam.identityId);
  clients.admin = clientOf('admin', staff.owner.identityId);
});
afterAll(async () => await app?.close());

describe.each(['main', 'admin'])('the reads of the %s server', (server) => {
  test('each is answered in a form that the old client knows', { timeout: 600_000 }, async () => {
    const ids = createIds();
    const faults = [];
    let asked = 0;
    let waiting = operations[server].filter((operation) => operation.effect === 'READ');
    // The lists first, which need nothing. What they tell opens the records, until nothing new is told.
    for (let before = -1; waiting.length > 0 && waiting.length !== before; ) {
      before = waiting.length;
      const next = [];
      for (const { name, group } of waiting) {
        const contract = (await contractsOf(server, group)).operations[name];
        if (contract === undefined || 'unbuilt' in contract) continue;
        const required = Object.entries(contract.input.shape)
          .filter(([, field]) => !field.safeParse(undefined).success)
          .map(([key]) => key);
        const input = ids.inputFor(required);
        if (input === null || !contract.input.safeParse(input).success) {
          next.push({ name, group });
          continue;
        }
        asked += 1;
        try {
          const answer = await clients[server].call(name, input);
          // A refusal is an answer: an id may be one of a record that this read does not show.
          if (answer.status !== 'ok') continue;
          ids.learn(group, answer.data);
          const read = contract.output.safeParse(answer.data);
          if (!read.success) faults.push(...realFaults(read.error.issues).map((fault) => `${name} ${fault}`));
        } catch (error) {
          if (!(error instanceof ApiFault)) throw error;
          faults.push(`${name}: ${error.message}`);
        }
      }
      waiting = next;
    }
    process.stdout.write(`${server}: ${asked} reads were asked. No input was found for ${waiting.length}\n`);
    expect(faults).toEqual([]);
    expect(asked).toBeGreaterThan(0);
  });
});

describe('the acts of the old client', () => {
  test('a change is done once, however often it is sent with its key', async () => {
    const send = () =>
      clients.main.call(
        'settings.default_wait_set',
        { default_wait_hours: 12 },
        { idempotencyKey: 'old-client-1', confirm: true },
      );
    const first = await send();
    expect(first.status).toBe('ok');
    expect(await send()).toEqual({ ...first, replayed: true });
    expect(await app.audit('settings.default_wait_set')).toHaveLength(1);
  });

  test('a refusal has its reason and its sentence', async () => {
    const answer = await clients.viewer.call('settings.default_wait_set', { default_wait_hours: 12 });
    expect(answer).toMatchObject({ status: 'refused', refusal: { reason: 'role' } });
    expect(answer.refusal.next.text).not.toBe('');
  });

  test('an operation that is gone is refused, and the client can say so', async () => {
    const answer = await clients.main.call('settings.no_such', {});
    expect(answer).toMatchObject({ status: 'refused', refusal: { reason: 'not_found' } });
  });
});
