/** How a job calls an operation: as an agent with the operations of its type, and as the system. */
import { codonic, createTestApp, type TestApp, tidewater } from '@superseo/api/testing';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { type AgentRun, createRouteCaller } from '../src/routes.ts';

let app: TestApp;
beforeAll(async () => {
  app = await createTestApp();
});
afterAll(() => app.close());

const run = (more: Partial<AgentRun> = {}): AgentRun => ({
  org_id: codonic.id,
  run_id: app.main.api.ids.next(),
  agent_type: 'supervisor',
  product_id: null,
  ...more,
});

it('reads as an agent of the organization, and as a job of it', async () => {
  const routes = createRouteCaller(app.main.api.pipeline);
  for (const [org, name] of [
    [codonic.id, codonic.name],
    [tidewater.id, tidewater.name],
  ] as const) {
    const answer = await routes.asSystem({ org_id: org, kind: 'runway.compute' }, 'settings.get', {});
    expect(answer.status).toBe('ok');
    expect(JSON.stringify(answer)).not.toContain(name === codonic.name ? tidewater.id : codonic.id);
  }
});

it('gives an agent no operation beyond those of its type, and takes away what the run may not use', async () => {
  const calls: { operations: ReadonlySet<string>; key: string | undefined }[] = [];
  const routes = createRouteCaller({
    async call({ caller, idempotencyKey }) {
      if (caller.kind !== 'platform_agent') throw new Error('It is no agent');
      calls.push({ operations: caller.operations as ReadonlySet<string>, key: idempotencyKey });
      return { status: 'ok', data: {} } as never;
    },
  });
  const about = run();
  await routes.asAgent(about, '3.1', 'settings.get', {});
  await routes.asAgent(
    { ...about, operations: new Set(['plan.get', 'org.delete']) },
    '3.1',
    'settings.get',
    {},
  );
  expect(calls[0]?.operations.has('org.delete')).toBe(false);
  expect(calls[0]?.operations.size).toBeGreaterThan(1);
  expect([...(calls[1]?.operations ?? [])]).toEqual(['plan.get']);
  // A step that is repeated after a stop has the same key, and so writes once.
  expect(calls[0]?.key).toBe(`run:${about.run_id}:3.1`);
  expect(calls[1]?.key).toBe(calls[0]?.key);
});

it('refuses an agent an operation of a person', async () => {
  const routes = createRouteCaller(app.main.api.pipeline);
  const answer = await routes.asAgent(run(), '1.1', 'settings.update', { time_zone: 'UTC' } as never);
  expect(answer.status).toBe('refused');
});
