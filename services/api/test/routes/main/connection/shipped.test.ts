import { createTestApp, type TestApp } from '@superseo/api/testing';
import { loadConnectors } from '@superseo/connectors';
import { afterAll, beforeAll, expect, test } from 'vitest';

let app: TestApp;
beforeAll(async () => {
  app = await createTestApp();
});
afterAll(() => app.close());

test('the catalog reads the adapters of this release, and each says how it is connected', async () => {
  const shipped = new Map((await loadConnectors()).map((one) => [one.provider, one.connect.kind]));
  const { providers } = await app.as.viewer.ok('connection.catalog', {});
  for (const { provider, asks, unavailable } of providers) {
    const kind = shipped.get(provider);
    expect(asks.how, provider).toBe(
      kind === undefined
        ? null
        : { oauth: 'consent', key: 'values', app_install: 'app_install', none: 'nothing' }[kind],
    );
    if (kind === undefined) expect(unavailable, provider).not.toBeNull();
    expect(asks.fields.length > 0, provider).toBe(kind === 'key');
  }
});
