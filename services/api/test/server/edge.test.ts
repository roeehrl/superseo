/** Defense-in-depth checks on `/edge/host` used by Caddy on-demand TLS. */
import { createTestApp, type TestApp } from '@superseo/api/testing';
import { afterAll, beforeAll, expect, test } from 'vitest';
import edge from '../../src/domain/edge/plugin.ts';

let app: TestApp;
beforeAll(async () => {
  app = await createTestApp({ plugins: [edge] });
});
afterAll(() => app.close());

const ask = (query: Record<string, string>, headers: Record<string, string> = {}, remoteAddress?: string) =>
  app.main.http
    .inject({ method: 'GET', url: '/edge/host', query, headers, remoteAddress })
    .then((res) => res.statusCode);

test('rejects forwarded proxy headers, public client IPs, and invalid hostnames', async () => {
  expect(await ask({ domain: 'reach.example.com' }, { 'x-forwarded-for': '198.51.100.7' })).toBe(404);
  expect(await ask({ domain: 'reach.example.com' }, { 'x-forwarded-host': 'reach.example.com' })).toBe(404);
  expect(await ask({ domain: 'reach.example.com' }, { forwarded: 'for=198.51.100.7' })).toBe(404);
  expect(await ask({ domain: 'reach.example.com' }, {}, '8.8.8.8')).toBe(404);
  for (const domain of ['', ' ', 'bad host', 'a/b', `${'a'.repeat(254)}.com`]) {
    expect(await ask({ domain }), JSON.stringify(domain)).toBe(404);
  }
});
