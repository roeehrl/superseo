/** DEPLOYMENT, from the variable to the connectors: only the server for everybody uses the live key of NimerPay (D47). */
import { createTestApp, testEnvironment } from '@superseo/api/testing';
import { createFakeNimerPay } from '@superseo/testing/fakes/nimerpay';
import { afterEach, expect, test } from 'vitest';
import { readConfig } from '../../src/config.ts';

let close: (() => Promise<void>) | undefined;
afterEach(async () => {
  await close?.();
  close = undefined;
});

/** A server that holds the live key, and what a question about our product comes to there. */
async function askWith(environment: Record<string, string>) {
  let fetch: typeof globalThis.fetch | undefined;
  const outside: typeof globalThis.fetch = (...asked) => {
    if (fetch === undefined) throw new Error('Nothing is asked while the server starts');
    return fetch(...asked);
  };
  const app = await createTestApp({ outside, environment });
  close = () => app.close();
  const pay = createFakeNimerPay({
    clock: app.clock,
    environment: 'live',
    manifest: { customers_are: 'organisations', plans: {} },
  });
  fetch = pay.fetch;
  const { rows } = await app.database
    .pool('superseo_owner')
    .query(`select id from provider_apps where provider = 'nimerpay'`);
  await app.staff.owner.ok('connector.key_set', { connector_id: rows[0].id, credential: pay.credential });
  const { host } = app.main.api.ports.connectors;
  const asked = { provider: 'nimerpay', connection_id: null, method: 'product', args: {} } as const;
  return { pay, read: () => host.read(null, asked) };
}

test('the live key is used in production', async () => {
  const { pay, read } = await askWith({ DEPLOYMENT: 'production' });
  expect((await read()).answer).toMatchObject({ environment: 'live', slug: 'superseo' });
  expect(pay.asked).toHaveLength(1);
});

test('the live key sends nothing from any other server', async () => {
  const { pay, read } = await askWith({});
  await expect(read()).rejects.toMatchObject({ kind: 'app_refused' });
  expect(pay.asked).toEqual([]);
});

test('no server starts without the variable, nor with a word that it does not know', () => {
  for (const server of ['main', 'admin'] as const) {
    const { DEPLOYMENT: _, ...rest } = testEnvironment(server);
    const read = (environment: Record<string, string>) => () => readConfig(environment, () => 'text');
    expect(read(rest)).toThrow('DEPLOYMENT: missing');
    expect(read({ ...rest, DEPLOYMENT: 'live' })).toThrow('DEPLOYMENT');
  }
});
