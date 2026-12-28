import { CallFailed } from '@superseo/llm';
import { beforeEach, describe, expect, it } from 'vitest';
import { embedKnowledge, embedQuery } from '../src/knowledge.ts';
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
const embedAll = (ids?: readonly string[]) =>
  embedKnowledge({ platform: world.test.admin, model: world.deps.model }, ids);

describe('the vectors of the knowledge base', () => {
  it('are made for an item that has none, or one of an earlier model, and for no other', async () => {
    await item('Write a clear readme');
    const old = await item('Tag every release', { embedding: '[1,2,3]', embedding_model: 'an-older-one' });
    expect(await embedAll()).toBe(2);
    expect(await embedAll()).toBe(0);
    // An item whose text changed is named, and gets a new one.
    expect(await embedAll([old.id as string])).toBe(1);
  });

  it('are made of the words of a search, and of no words not', async () => {
    const vector = await embedQuery(world.deps.model, 'release notes', world.orgId);
    expect(vector?.length).toBeGreaterThan(0);
    expect(await embedQuery(world.deps.model, '  ', world.orgId)).toBeNull();
  });

  it('are none when a call for one fails, whatever the reason, and a fault of ours stays a fault', async () => {
    world.anthropic.setKeyAccepted(false);
    world.gemini.setKeyAccepted(false);
    expect(await embedQuery(world.deps.model, 'release', world.orgId)).toBeNull();
    const at = { costMicros: 0, callId: null, callAt: null };
    for (const kind of ['budget', 'refused'] as const) {
      const embed = () => Promise.reject(new CallFailed(kind as 'budget', 'No', at));
      expect(await embedQuery({ embed }, 'release', world.orgId)).toBeNull();
    }
    const broken = () => Promise.reject(new TypeError('A fault'));
    await expect(embedQuery({ embed: broken }, 'release', world.orgId)).rejects.toThrow('A fault');
  });
});

describe('what a definition is given', () => {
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
    const block = pieces.find(({ subject }) => subject === 'shared_knowledge');
    expect(block).toMatchObject({
      layer: 9,
      content: { text: expect.stringContaining('Tag every release') },
    });
    expect(String(block?.content.text)).not.toContain('Key:');
    const row = await world.query((trx) =>
      trx
        .selectFrom('runs')
        .select('knowledge_item_versions')
        .where('id', '=', run)
        .executeTakeFirstOrThrow(),
    );
    expect(row.knowledge_item_versions).toEqual([{ item_id: id, version: 3 }]);
  });

  it('prints a Key line for each knowledge item that carries a key, matching evaluation cases', async () => {
    const withKey = '0198c0de-0000-7000-8000-000000000002';
    const withoutKey = '0198c0de-0000-7000-8000-000000000003';
    world.handlers.set('knowledge.search', () => ({
      status: 'ok',
      data: {
        items: [
          {
            id: withKey,
            version: 2,
            key: 'base.title',
            title: 'The title says what the page is',
            statement: 'Each page has a title of its own.',
          },
          {
            id: withoutKey,
            version: 1,
            key: null,
            title: 'No key item',
            statement: 'No playbook key is attached.',
          },
        ],
      },
    }));
    world.script('drafter.write', { output: { text: 'x' } });
    const run = await world.draft();
    await world.work(run);
    const { pieces } = await world.run(run);
    const text = String(pieces.find(({ subject }) => subject === 'shared_knowledge')?.content.text ?? '');
    expect(text).toContain(
      '## The title says what the page is\nKey: base.title\nEach page has a title of its own.',
    );
    expect(text).toContain('## No key item\nNo playbook key is attached.');
  });
});
