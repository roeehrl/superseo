/** What a notice of GitHub about a release sets off. Chapter 12 section 5.3, chapter 10 section 5.6. */
import { createHmac } from 'node:crypto';
import { codonic, createTestApp, type TestApp } from '@superseo/api/testing';
import { json } from '@superseo/db';
import { buildConnection } from '@superseo/testing/builders/connections_browser';
import { buildProduct, buildProductSource } from '@superseo/testing/builders/product';
import { sql } from 'kysely';
import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest';
import { asJob } from '../domain/machines/call.ts';
import plugin from './plugin.ts';

const webhook_secret = 'the secret of the notices';
const repository = 'codonic/pad';
const org_id = codonic.id;
let app: TestApp;
let of: { product_id: string; product_source_id: string };
let deliveries = 0;

beforeAll(async () => {
  app = await createTestApp({ plugins: [plugin] });
  const { database, ids, ports } = app.admin.api;
  await asJob(
    { database, clock: app.clock, ids, jobs: ports.jobs },
    { server: 'admin', orgId: null, jobKind: 'connection.health_check' },
    (call) =>
      ports.secrets.setPlatformSecret(
        call,
        { table: 'provider_apps', key: 'github' },
        JSON.stringify({ webhook_secret }),
      ),
  );
  await buildConnection(app.build, {
    org_id,
    provider: 'github',
    external_id: '4711',
    state: 'healthy',
    connected_at: app.build.at(),
    granted_resources: json([{ ref: repository, name: repository, kind: 'repository' }]) as never,
    selected_resources: [repository],
  });
});
beforeEach(async () => {
  const product = await buildProduct(app.build, { org_id });
  // The one before is out of the way: a notice is for every product that has the repository.
  await app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
    sql`update product_sources set removed_at = ${app.clock.now()} where repository = ${repository}`.execute(
      trx,
    ),
  );
  const source = await buildProductSource(app.build, {
    org_id,
    product_id: product.id,
    kind: 'repository',
    url: `https://github.com/${repository}`,
    repository,
  });
  of = { product_id: product.id, product_source_id: source.id };
});
afterAll(() => app.close());

async function send(event: string, body: object): Promise<void> {
  const payload = JSON.stringify({
    installation: { id: 4711 },
    repository: { full_name: repository },
    ...body,
  });
  deliveries += 1;
  const { statusCode } = await app.main.http.inject({
    method: 'POST',
    url: '/hooks/github',
    headers: {
      'content-type': 'application/json',
      'x-github-event': event,
      'x-github-delivery': `release-${deliveries}`,
      'x-hub-signature-256': `sha256=${createHmac('sha256', webhook_secret).update(payload).digest('hex')}`,
    },
    payload,
  });
  expect(statusCode).toBe(204);
}
/** The payloads of the jobs of this test's product. */
const queued = (kind: Parameters<TestApp['fakes']['jobs']['of']>[0]) =>
  app.fakes.jobs
    .of(kind)
    .map(({ payload }) => payload)
    .filter(
      (payload) => payload.product_id === of.product_id || payload.product_source_id === of.product_source_id,
    );

const release = (tag_name: string, more: object = {}) => ({
  action: 'published',
  release: {
    id: 1,
    tag_name,
    html_url: `https://github.com/${repository}/releases/${tag_name}`,
    draft: false,
    prerelease: false,
    published_at: '2027-01-12T09:00:00Z',
  },
  ...more,
});
const run = (more: object = {}) => ({
  action: 'completed',
  workflow_run: {
    id: 9,
    path: '.github/workflows/install-test.yml',
    status: 'completed',
    conclusion: 'success',
    head_branch: 'v1.5.0',
    head_sha: 'a'.repeat(40),
    html_url: `https://github.com/${repository}/actions/runs/9`,
    ...more,
  },
});

test('a release has its install test read and the product tried', async () => {
  await send('release', release('v1.5.0'));
  const { product_id, product_source_id } = of;
  expect(queued('collect.install_test')).toEqual([{ org_id, product_source_id, tag: 'v1.5.0' }]);
  expect(queued('trial.run')).toEqual([{ org_id, product_id, release_tag: 'v1.5.0' }]);
  expect(queued('collect.github_activity')).toEqual([{ org_id, product_source_id }]);
});

test('a pre-release is tested and no agent tries it, and an edited release is neither', async () => {
  const { release: one } = release('v2.0.0-beta.1');
  await send('release', { action: 'published', release: { ...one, prerelease: true } });
  await send('release', release('v1.4.0', { action: 'edited' }));
  expect(queued('collect.install_test')).toMatchObject([{ tag: 'v2.0.0-beta.1' }]);
  expect(queued('trial.run')).toEqual([]);
});

test('the end of an install test has its result read, and no other run does', async () => {
  await send('workflow_run', { ...run(), action: 'requested' });
  await send('workflow_run', run({ path: '.github/workflows/ci.yml' }));
  await send('workflow_run', run({ head_branch: 'main' }));
  expect(queued('collect.install_test')).toEqual([]);
  await send('workflow_run', run({ conclusion: 'failure' }));
  expect(queued('collect.install_test')).toMatchObject([{ tag: 'v1.5.0' }]);
  expect(queued('collect.github_activity')).toEqual([]);
});
