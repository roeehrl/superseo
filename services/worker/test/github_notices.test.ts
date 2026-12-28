/** POST /hooks/github: chapter 12 sections 4.1 and 4.2. */
import { createHmac } from 'node:crypto';
import { buildMetricSource } from '@superseo/testing/builders/measurement';
import { sql } from 'kysely';
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest';
import plugin from '../../api/src/github_notices/plugin.ts';
import {
  discussions,
  freshWorld,
  github,
  issuesSince,
  openWorld,
  org_id,
  pad,
  productOf,
  releases,
  setWebhookSecret,
  snapshots,
  type World,
  webhookSecret,
  work,
} from './github/world.ts';

let world: World;
beforeAll(async () => {
  world = await openWorld({ plugins: [plugin] });
  await setWebhookSecret(world);
}, 60_000);
afterAll(() => world?.close());
beforeEach(() => freshWorld(world));

let deliveries = 0;
const nextDelivery = (): string => {
  deliveries += 1;
  return `delivery-${deliveries}`;
};
const about = { installation: { id: 4711 }, repository: { full_name: pad } };
async function send(
  event: string,
  body: object,
  { secret = webhookSecret, delivery = nextDelivery() }: { secret?: string | null; delivery?: string } = {},
) {
  const payload = JSON.stringify(body);
  const answer = await world.app.main.http.inject({
    method: 'POST',
    url: '/hooks/github',
    headers: {
      'content-type': 'application/json',
      'x-github-event': event,
      'x-github-delivery': delivery,
      ...(secret === null
        ? {}
        : { 'x-hub-signature-256': `sha256=${createHmac('sha256', secret).update(payload).digest('hex')}` }),
    },
    payload,
  });
  return answer.statusCode;
}
const star = { action: 'created', starred_at: '2027-01-12T08:59:00Z', ...about };
const starred = { ...star, repository: { ...about.repository, stargazers_count: 413 } };
const issue = { action: 'opened', issue: github.issue(12), ...about };
const queued = (kind: string) => world.app.fakes.jobs.of(kind as never);

describe('POST /hooks/github', () => {
  test('takes nothing that GitHub did not sign', async () => {
    const { source_id } = await productOf(world);
    const before = queued('collect.github_activity').length;
    expect(await send('issues', issue, { secret: null })).toBe(401);
    expect(await send('issues', issue, { secret: 'another secret' })).toBe(401);
    expect(queued('collect.github_activity')).toHaveLength(before);
    expect(source_id).toBeTruthy();
  });

  test('a conversation reads the activity of the repository, once for one delivery', async () => {
    const { product_id, source_id } = await productOf(world);
    const before = queued('collect.github_activity').length;
    expect(await send('issues', issue, { delivery: 'the-same' })).toBe(204);
    expect(await send('issues', issue, { delivery: 'the-same' })).toBe(204);
    const jobs = queued('collect.github_activity').slice(before);
    expect(jobs).toMatchObject([
      { payload: { org_id, product_source_id: source_id }, key: `collect.github_activity:${source_id}` },
    ]);
    // What the notice queued is what the job takes.
    world.github.put(
      issuesSince('2026-12-16T00:00:00Z', [
        github.issue(12, { created_at: '2027-01-11T08:00:00Z', comments: 0 }),
      ]),
      issuesSince('2026-10-15T00:00:00Z', []),
      discussions(),
      releases(),
    );
    await world.worker.add('collect.github_activity', jobs[0]?.payload as never);
    expect(await work(world, 'collect.github_activity')).toMatchObject([{ outcome: 'done' }]);
    const counted = await snapshots(world, product_id, 'github.outside_issues');
    expect(counted.find(({ day }) => day === '2027-01-11')?.value).toBe(1);
  });

  test('a star reads the numbers, and who gave it is written nowhere', async () => {
    const { product_id } = await productOf(world);
    const source = await buildMetricSource(world.app.build, {
      org_id,
      product_id,
      source: 'github_repository',
      target: pad,
      connection_id: world.connection_id,
    });
    expect(await send('star', { ...starred, sender: github.user('omar-who-starred') })).toBe(204);
    const job = queued('collect.github_repository').at(-1);
    expect(job).toMatchObject({ payload: { org_id, metric_source_id: source.id } });
    expect(JSON.stringify(world.app.fakes.jobs)).not.toContain('omar-who-starred');
  });

  test('a release reads the activity, and an installation that changed is checked', async () => {
    const { source_id } = await productOf(world);
    const before = queued('collect.github_activity').length;
    expect(await send('release', { action: 'published', release: github.release('v1.5.0'), ...about })).toBe(
      204,
    );
    expect(queued('collect.github_activity').slice(before)).toMatchObject([
      { payload: { product_source_id: source_id } },
    ]);
    expect(
      await send('installation', {
        action: 'suspend',
        installation: { id: 4711, account: github.user('codonic'), permissions: {} },
      }),
    ).toBe(204);
    expect(queued('connection.health_check').at(-1)).toMatchObject({
      payload: { org_id, connection_id: world.connection_id },
    });
  });

  test('answers and reads nothing for what is not ours, or what an admin left out', async () => {
    await productOf(world);
    const before = queued('collect.github_activity').length;
    expect(await send('issues', { ...issue, installation: { id: 99 } })).toBe(204);
    expect(await send('ping', { zen: 'Keep it logically awesome.' })).toBe(204);
    expect(await send('issues', { action: 'opened' })).toBe(204);
    await world.query(
      sql`update connections set selected_resources = array['codonic/other'] where id = ${world.connection_id}`,
    );
    expect(await send('issues', issue)).toBe(204);
    await world.query(
      sql`update connections set selected_resources = array[${pad}] where id = ${world.connection_id}`,
    );
    expect(queued('collect.github_activity')).toHaveLength(before);
  });
});
