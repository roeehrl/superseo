import { randomUUID } from 'node:crypto';
import { codonic, createTestApp, people, type TestApp } from '@superseo/api/testing';
import type { InstructionTest } from '@superseo/api-contract/ops/main/instruction';
import { json } from '@superseo/db';
import { buildInstructionVersion, buildRun } from '@superseo/testing/builders/knowledge_agents';
import { buildCampaign } from '@superseo/testing/builders/plans';
import { buildAudience, buildProduct } from '@superseo/testing/builders/product';
import { buildVenue } from '@superseo/testing/builders/venue';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { stored } from '../run/world.ts';
import { add, layerOf, makeCurrent, type Save, seedLayers } from './world.ts';

const org_id = codonic.id;
let app: TestApp;
beforeAll(async () => {
  app = await createTestApp();
  await seedLayers(app);
});
afterAll(() => app.close());

const product = () => buildProduct(app.build, { org_id, name: 'Pad' });
const save = (input: Save) => app.as.member.ok('instruction.save', input);
const row = (id: string) => app.find('instruction_versions', id);
const asked = async (operation: 'instruction.activate' | 'instruction.rollback', version_id: string) => {
  const answer = await app.as.admin.call(operation, { version_id });
  if (answer.status !== 'needs_confirm') throw new Error(JSON.stringify(answer));
  return answer.would.what;
};
/** A product layer in force, and a draft that starts from it. */
async function drafted(items: Save['items'] = add('Name the price.')) {
  const { id: product_id } = await product();
  const { layer, version } = await layerOf(app, { product_id }, ['Be brief.', 'Say who made it.']);
  const draft = await save({ layer: 'product', product_id, items });
  return { product_id, layer, version, draft };
}

/** Writes the end of a test into a version, as `eval.run` does. */
const keepTest = (id: string, more: Partial<InstructionTest>) => {
  const at = app.clock.now().toISOString();
  const answer = {
    output: 'An answer',
    words: 2,
    checks_passed: 1,
    checks: 1,
    failed_checks: [],
    cost_micros: 1000,
    duration_ms: 900,
    run_id: null,
  };
  const names = ['A price', 'A reply', 'A post'];
  const cases = names.map((name) => ({ id: randomUUID(), task: 'drafter.write' as const, name }));
  const kept: InstructionTest = {
    state: 'done',
    started_at: at,
    finished_at: at,
    against: null,
    cases,
    repeats: 3,
    estimated_cost_micros: 1000,
    cost_micros: 1000,
    duration_ms: 900,
    results: cases.map((one, place) => ({
      case_id: one.id,
      version: answer,
      against: answer,
      passed: place !== 1,
      judge: { prefers: place === 0 ? 'version' : 'neither', score: 1, reason: 'Shorter' },
    })),
    failed_reason: null,
    failed_run_id: null,
    ...more,
  };
  return app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
    trx
      .updateTable('instruction_versions')
      .set({ test_result: json(kept), tested_at: app.clock.now() })
      .where('id', '=', id)
      .execute(),
  );
};

describe('instruction.activate', () => {
  test('makes the draft what runs that start after it read, and leaves the others on theirs', async () => {
    const { product_id, layer, version, draft } = await drafted();
    const run = await buildRun(app.build, {
      org_id,
      product_id,
      state: 'running',
      instruction_version_ids: [version.id],
    });
    const shown = await app.as.admin.ok('instruction.activate', { version_id: draft.id });
    expect(shown).toMatchObject({
      id: draft.id,
      state: 'current',
      made_current_at: app.clock.now().toISOString(),
      made_current_by: { id: people.omar.membershipId },
    });
    expect((await row(version.id))?.state).toBe('superseded');
    expect((await app.find('instructions', layer.id))?.current_version_id).toBe(draft.id);
    const { blocks } = await app.as.viewer.ok('instruction.get', { agent_type: 'drafter', product_id });
    expect(blocks.find((block) => block.layer === 5)?.text).toBe(
      '- Be brief.\n- Say who made it.\n- Name the price.',
    );
    expect((await app.find('runs', run.id))?.instruction_version_ids).toEqual([version.id]);
    expect((await app.audit('instruction.activate')).at(-1)).toMatchObject({
      details: { before_version: 1, after_version: 2, test: 'not_tested' },
    });

    // Asked once more it is as it was asked, and nothing is written.
    expect(await asked('instruction.activate', draft.id)).toContain('is current already');
    const events = (await app.events()).length;
    expect((await app.as.admin.ok('instruction.activate', { version_id: draft.id })).state).toBe('current');
    expect(await app.events()).toHaveLength(events);
  });

  test('is for an admin', async () => {
    const { draft } = await drafted();
    expect(await app.as.member.refused('instruction.activate', { version_id: draft.id })).toMatchObject({
      reason: 'role',
      needs: 'admin',
    });
    expect((await row(draft.id))?.state).toBe('draft');
  });

  test('says plainly that the draft was not tested, and what it changes', async () => {
    const { draft } = await drafted([
      { do: 'rewrite', id: 'rule-1', text: 'Be very brief.' },
      { do: 'retire', id: 'rule-2' },
      ...add('Name the price.'),
    ]);
    const what = await asked('instruction.activate', draft.id);
    expect(what).toContain('Product of Pad, version 2, would be current.');
    expect(what).toContain('It was not tested on the saved cases.');
    expect(what).toContain(
      'Against version 1 it adds "Name the price.", and rewrites 1 rule, to "Be very brief.", and takes out "Say who made it.".',
    );
    expect(what).toContain('runs under way finish on the version they began with');
  });

  test('shows how it did on the saved cases, and against what', async () => {
    const { product_id, version, draft } = await drafted();
    await keepTest(draft.id, { against: { id: version.id, version: 1 } });
    const what = await asked('instruction.activate', draft.id);
    expect(what).toContain('2 of 3 saved cases passed, tested 2027-01-12 at ');
    expect(what).toContain('Not passed: "A reply".');
    expect(what).toContain('preferred it in 1, version 1 in 0, and neither in 2.');
    expect(what).not.toContain('is current now');

    const other = await save({ layer: 'product', product_id, items: add('Be kind.') });
    await makeCurrent(app, other.id);
    expect(await asked('instruction.activate', draft.id)).toContain(
      `Version ${other.version} is current now, and it was not held against that one.`,
    );
  });

  test.each([
    [
      { state: 'running' as const, finished_at: null, results: [] },
      'is still running, so it is not tested yet',
    ],
    [
      { state: 'failed' as const, failed_reason: 'no model answered', results: [] },
      'It was not tested on the saved cases: the test could not finish (no model answered).',
    ],
    [{ against: null }, 'It was not held against version 1, which is current now.'],
  ])('a test that is %j is no result', async (more, words) => {
    const { draft } = await drafted();
    await keepTest(draft.id, more);
    expect(await asked('instruction.activate', draft.id)).toContain(words);
    // It informs the person and is no gate.
    expect((await app.as.admin.ok('instruction.activate', { version_id: draft.id })).state).toBe('current');
  });

  test('makes the first version of a layer current', async () => {
    const { id: product_id } = await product();
    const draft = await save({ layer: 'product', product_id, items: add('Be brief.') });
    expect(await asked('instruction.activate', draft.id)).toContain(
      'It is the first version of this layer in force, with 1 rule.',
    );
    expect(await app.as.admin.ok('instruction.activate', { version_id: draft.id })).toMatchObject({
      state: 'current',
      version: 1,
    });
  });

  test('refuses a rule that the rulebook has come to stand against since it was saved', async () => {
    const { draft } = await drafted(add('Always write a comment at r/late-rule first.'));
    await buildVenue(app.build, {
      network: 'reddit',
      community: 'late-rule',
      name: 'r/late-rule',
      text_tier: 'brief_only',
    });
    const refusal = { reason: 'guardrail', field: 'rulebook' };
    expect(await app.as.admin.refused('instruction.activate', { version_id: draft.id })).toMatchObject(
      refusal,
    );
    expect(await app.as.admin.call('instruction.activate', { version_id: draft.id })).toMatchObject({
      status: 'refused',
      refusal,
    });
    expect((await row(draft.id))?.state).toBe('draft');
  });

  test('sends one that was in force to the rollback, and finds none of the platform’s', async () => {
    const { version, draft } = await drafted();
    await app.as.admin.ok('instruction.activate', { version_id: draft.id });
    expect(await app.as.admin.refused('instruction.activate', { version_id: version.id })).toMatchObject({
      reason: 'state',
      next: { operation: 'instruction.rollback' },
    });
    const { blocks } = await app.as.viewer.ok('instruction.get', { agent_type: 'drafter' });
    const version_id = blocks[0]?.version?.id ?? '';
    for (const name of ['instruction.activate', 'instruction.rollback'] as const) {
      expect(await app.as.admin.refused(name, { version_id })).toMatchObject({ reason: 'not_found' });
    }
  });
});

describe('instruction.rollback', () => {
  test('a member makes an earlier version current again, and the later one stays to go back to', async () => {
    const { layer, version, draft } = await drafted();
    await app.as.admin.ok('instruction.activate', { version_id: draft.id });
    const first = (await row(version.id))?.made_current_at as Date;
    app.clock.advance(60_000);
    const what = await asked('instruction.rollback', version.id);
    expect(what).toContain('version 1, would be current again.');
    expect(what).toContain('Against version 2 it takes out "Name the price.".');

    const shown = await app.as.member.ok('instruction.rollback', { version_id: version.id });
    expect(shown).toMatchObject({
      id: version.id,
      version: 1,
      state: 'current',
      made_current_by: { id: people.lin.membershipId },
    });
    expect(Date.parse(shown.made_current_at ?? '')).toBeGreaterThan(first.getTime());
    expect((await row(draft.id))?.state).toBe('superseded');
    expect((await app.find('instructions', layer.id))?.current_version_id).toBe(version.id);

    expect(await asked('instruction.rollback', version.id)).toContain('is current already');
    expect((await app.as.member.ok('instruction.rollback', { version_id: draft.id })).version).toBe(2);
  });

  test('a draft was never in force', async () => {
    const { draft } = await drafted();
    expect(await app.as.member.refused('instruction.rollback', { version_id: draft.id })).toMatchObject({
      reason: 'state',
      next: { operation: 'instruction.activate' },
    });
  });

  test('says when a rule of a lesson goes with it, and when nothing changes', async () => {
    const { layer, version } = await drafted();
    const rules = version.items as { id: string; text: string }[];
    const learned = {
      id: 'learned',
      version: 1,
      text: 'Name one other option.',
      source: { kind: 'lesson', lesson_id: randomUUID() },
    };
    const make = async (number: number, items: readonly unknown[]) => {
      const made = await buildInstructionVersion(app.build, {
        org_id,
        instruction_id: layer.id,
        version: number,
        items: stored(items),
      });
      await makeCurrent(app, made.id);
    };
    await make(7, [...rules, learned]);
    expect(await asked('instruction.rollback', version.id)).toContain(
      '1 rule of those that go came from a lesson, which stays applied without it.',
    );
    await make(8, rules);
    expect(await asked('instruction.rollback', version.id)).toContain('It has the same rules as version 8.');
  });
});

test('a campaign layer goes the same way', async () => {
  const { id: product_id } = await product();
  const audience = await buildAudience(app.build, { org_id, product_id });
  const campaign = await buildCampaign(app.build, { org_id, product_id, audience_id: audience.id });
  const draft = await save({ layer: 'campaign', campaign_id: campaign.id, items: add('Name the day.') });
  await app.as.admin.ok('instruction.activate', { version_id: draft.id });
  expect((await app.audit('instruction.activate')).at(-1)).toMatchObject({ product_id });
});
