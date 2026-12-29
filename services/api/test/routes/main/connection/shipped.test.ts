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

test('chrome_web_store asks for a publisher ID instead of a Mastodon server address', async () => {
  const pool = app.database.pool('superseo_owner');
  const { rows } = await pool.query("select id from provider_apps where provider = 'google'");
  await app.staff.owner.ok('connector.key_set', {
    connector_id: rows[0].id,
    credential: { client_id: 'c', client_secret: 's' },
  });
  const refusal = await app.as.admin.refused('connection.connect', {
    provider: 'chrome_web_store',
    host: 'not-a-valid-publisher',
  });
  expect(refusal).toMatchObject({
    reason: 'invalid',
    field: 'host',
    next: { text: expect.stringContaining('Give your Chrome Web Store publisher ID') },
  });
  expect(JSON.stringify(refusal)).not.toContain('social.example');
});
