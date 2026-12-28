/** A release by default that was undone is not taken a second time. Chapter 21 section 26. */
import { createTestApp, people, type TestApp } from '@superseo/api/testing';
import { createTestIds } from '@superseo/testing';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { createDefaults, undoDecision } from '../../../../src/domain/machines/index.ts';
import { asPerson, closedRound, dayMs, org_id, released } from './world.ts';

let app: TestApp;
beforeAll(async () => {
  app = await createTestApp();
});
afterAll(() => app.close());

test('a version whose default was undone waits for a person, however often it is asked for', async () => {
  const { product, set } = await released(app);
  await closedRound(app, set, 5);
  const add = (text: string) =>
    app.as.member.ok('sample.prompt_add', {
      product_id: product.id,
      text,
      need: 'Check a plan set',
      kind: 'best_of',
    });
  const ask = async () => {
    const answer = await app.as.member.call('sample.set_release', { product_id: product.id });
    expect(answer.status).toBe('pending_approval');
    const { next } = await app.as.viewer.ok('sample.set_get', { product_id: product.id });
    return next;
  };
  await add('a later question');
  const first = await ask();
  expect(first?.release.default_action).toBe('release');

  const { api } = app.main;
  await app.clock.advance(2 * dayMs);
  const defaults = createDefaults({
    database: api.database,
    clock: app.clock,
    ids: createTestIds(7_001),
    jobs: api.ports.jobs,
    machines: api.ports.machines,
    pipeline: api.pipeline,
    hard: api.config.hard,
  });
  const record = { record_kind: 'prompt_set', record_id: first?.id ?? '' } as const;
  expect(await defaults.take({ org_id, ...record })).toBe('taken');
  expect(await app.find('prompt_sets', record.record_id)).toMatchObject({ state: 'released' });
  const person = { identityId: people.lin.identityId, operation: 'decision.undo' };
  await asPerson(app, person, (call) => undoDecision(call, api.ports.machines, record));
  expect(await app.find('prompt_sets', record.record_id)).toMatchObject({
    state: 'waiting_release',
    default_action: 'wait',
  });

  expect(await ask()).toMatchObject({ id: record.record_id, release: { default_action: 'wait' } });
  // It is the same decision when more is written into it.
  await add('one more question');
  expect(await ask()).toMatchObject({ id: record.record_id, release: { default_action: 'wait' } });
});
