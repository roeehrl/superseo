import { beforeEach, describe, expect, it } from 'vitest';
import { embedKnowledge, embedQuery, searchKnowledge } from '../src/knowledge.ts';
import { createWorld, type World } from './world.ts';

let world: World;
beforeEach(async () => {
  world = await createWorld();
});
const item = (title: string, more = {}) =>
  world.build.row('knowledge_items', {
    kind: 'tactic',
    title,
    statement: `${title}.`,
    surface: 'oss',
    evidence_strength: 'documented',
    confidence: 'high',
    ...more,
  });
const search = async (words: string, more = {}) => {
  const vector = await embedQuery(world.deps.model, words, world.orgId);
  return world.asJob({ orgId: world.orgId, jobKind: 'run.step' }, ({ trx }) =>
    searchKnowledge(trx, { orgId: world.orgId, productId: world.productId, words, vector, ...more }),
  );
};

describe('the search over the knowledge base', () => {
  it('finds the nearest first, by the vectors of the current model', async () => {
    await item('Write a clear readme');
    await item('Answer issues within a day');
    expect(await embedKnowledge({ platform: world.test.admin, model: world.deps.model })).toBe(2);
    expect(await embedKnowledge({ platform: world.test.admin, model: world.deps.model })).toBe(0);
    const text = 'Answer issues within a day\nAnswer issues within a day.';
    const [first] = await search(text);
    expect(first?.title).toBe('Answer issues within a day');
  });

  it('goes by words where an item has no vector of the current model', async () => {
    await item('Tag every release', { embedding: '[1,2,3]', embedding_model: 'an-older-one' });
    await item('Something else');
    expect((await search('release tags or notes')).map(({ title }) => title)).toEqual(['Tag every release']);
  });

  it('never gives a vetoed or a retired item, puts a pinned one first, and marks what is stale', async () => {
    const vetoed = await item('Release parties');
    await item('Release dance', {
      state: 'retired',
      retired_at: world.build.at(),
      retired_reason: 'contradicted',
    });
    await item('Release notes', { verify_due_at: world.build.at(-1_000) });
    const pinned = await item('Unrelated words');
    await item('Release in a store', { product_types: ['store_app'] });
    await world.build.row('org_knowledge_prefs', {
      org_id: world.orgId,
      item_id: vetoed.id,
      kind: 'veto',
      reason: 'Not us',
    });
    await world.build.row('org_knowledge_prefs', { org_id: world.orgId, item_id: pinned.id, kind: 'pin' });
    const found = await search('release');
    expect(found.map(({ title, pinned: is, stale }) => [title, is, stale])).toEqual([
      ['Unrelated words', true, false],
      ['Release notes', false, true],
    ]);
  });

  it('goes by words when no model makes vectors', async () => {
    await item('Tag every release');
    world.anthropic.setKeyAccepted(false);
    world.gemini.setKeyAccepted(false);
    expect((await search('release')).map(({ title }) => title)).toEqual(['Tag every release']);
  });

  it('stands in layer 9 of a prompt, as the platform’s own material, with the versions in the run', async () => {
    const id = '0198c0de-0000-7000-8000-000000000001';
    world.handlers.set('knowledge.search', () => ({
      status: 'ok',
      data: { items: [{ id, version: 3, title: 'Tag it', statement: 'Tag every release' }] },
    }));
    world.script('drafter.write', { output: { text: 'x' } });
    const run = await world.draft();
    await world.work(run);
    const { pieces } = await world.run(run);
    expect(pieces.find(({ subject }) => subject === 'shared_knowledge')).toMatchObject({
      layer: 9,
      content: { text: expect.stringContaining('Tag every release') },
    });
    const row = await world.query((trx) =>
      trx
        .selectFrom('runs')
        .select('knowledge_item_versions')
        .where('id', '=', run)
        .executeTakeFirstOrThrow(),
    );
    expect(row.knowledge_item_versions).toEqual([{ item_id: id, version: 3 }]);
  });
});
