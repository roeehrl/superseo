/** The search of the platform's own research, through the real host and its adapter: it belongs to no organization. */
import { buildKnowledgeItem } from '@superseo/testing/builders/knowledge_agents';
import { sql } from 'kysely';
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { createWorld, day, noWords, type World } from './research/world.ts';

vi.setConfig({ testTimeout: 60_000, hookTimeout: 120_000 });

let world: World;
let answer: object = {};
const asked: URL[] = [];
beforeAll(async () => {
  world = await createWorld({
    outside: async (request) => {
      asked.push(new URL(request instanceof Request ? request.url : request));
      return Response.json(answer);
    },
  });
});
afterAll(() => world.close());
beforeEach(async () => {
  await world.reset();
  asked.length = 0;
});

const dueItem = () =>
  buildKnowledgeItem(world.app.build, {
    kind: 'fact',
    title: 'A store title has 30 characters',
    state: 'due',
    last_verified_at: new Date(world.app.clock.now().getTime() - 61 * day),
  });
const verify = async (id: string) => {
  await world.worker.add('research.verify', { knowledge_item_id: id });
  return world.drive(world.worker.work());
};

test('a page that the search found verifies an item, and no organization is charged', async () => {
  const item = await dueItem();
  const site = world.site();
  site.serve('/limits', 'A title may have 30 characters.');
  answer = {
    results: [{ url: site.at('/limits'), title: 'Limits', content: 'Titles' }],
    unresponsive_engines: [],
  };
  world.rounds({ searches: ['store title limit'] }, { open: [site.at('/limits')] }, { is_done: true });
  world.reports({
    verdict: 'still_true',
    new_words: noWords,
    because: null,
    quotes: [
      {
        url: site.at('/limits'),
        quote: 'A title may have 30 characters.',
        publisher: 'The store',
        source_kind: 'documented',
        source_date: null,
      },
    ],
    why: 'The page says so.',
    speaks_against: '',
  });
  expect((await verify(item.id))[0]).toMatchObject({ kind: 'research.verify', outcome: 'done' });
  expect(asked.map((url) => url.searchParams.get('q'))).toEqual(['store title limit']);
  expect(await world.app.find('knowledge_items', item.id)).toMatchObject({ state: 'live' });
  const charged = await world.rows(
    sql`select key from idempotency_keys where operation = 'use' and org_id is not null`,
  );
  expect(charged).toEqual([]);
});

test('engines that block the server let the run come back, and the item stays due', async () => {
  const item = await dueItem();
  answer = { results: [], unresponsive_engines: [['duckduckgo', 'CAPTCHA']] };
  world.rounds({ searches: ['store title limit'] });
  expect(await verify(item.id)).toMatchObject([{ outcome: 'waits' }]);
  expect(await world.app.find('knowledge_items', item.id)).toMatchObject({ state: 'due' });
  expect(world.asked('researcher.report')).toEqual([]);
});
