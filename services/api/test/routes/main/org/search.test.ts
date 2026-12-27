import { codonic, createTestApp, type TestApp, tidewater } from '@superseo/api/testing';
import { screenPath } from '@superseo/api-contract/ops';
import { buildDraft } from '@superseo/testing/builders/draft';
import { buildAgent, buildRun } from '@superseo/testing/builders/knowledge_agents';
import { buildLead, buildLeadPerson } from '@superseo/testing/builders/outreach';
import { buildTask } from '@superseo/testing/builders/plans';
import { buildProduct } from '@superseo/testing/builders/product';
import { buildVenue } from '@superseo/testing/builders/venue';
import { afterAll, beforeAll, expect, test } from 'vitest';

let app: TestApp;
let product_id: string;
let other: string;
const ids: Record<string, string> = {};
const org_id = codonic.id;

beforeAll(async () => {
  app = await createTestApp();
  const product = await buildProduct(app.build, { org_id, key: 'pad', name: 'Quillfeather Pad' });
  product_id = product.id;
  other = (await buildProduct(app.build, { org_id, key: 'lamp', name: 'Lamp' })).id;
  const venue = await buildVenue(app.build, { name: 'Quillfeather forum', network: 'forum' });
  const { draft } = await buildDraft(app.build, {
    org_id,
    product_id,
    venue_id: venue.id,
    body: 'We wrote about the quillfeather, with 100% care.',
  });
  const lead = await buildLead(app.build, { org_id, product_id: other, name: 'Heron Press' });
  await buildLeadPerson(app.build, {
    org_id,
    lead_id: lead.id,
    name: 'Ada Quillfeather',
    email: 'ada.secretbox@heron.example',
  });
  const agent = await buildAgent(app.build, {
    org_id,
    kind: 'custom',
    agent_type: 'researcher',
    name: 'Quillfeather scout',
  });
  const run = await buildRun(app.build, { org_id, product_id, agent_id: agent.id, agent_type: 'custom' });
  const task = await buildTask(app.build, {
    org_id,
    product_id,
    title: 'Reply about Quillfeather',
    kind: 'communities.community_reply',
    state: 'needs_person',
    queue_group: 'post_by_hand',
  });
  const later = await buildTask(app.build, { org_id, product_id, title: 'Quillfeather guide' });
  Object.assign(ids, {
    product: product.id,
    venue: venue.id,
    draft: draft.id,
    lead: lead.id,
    run: run.id,
    task: task.id,
    later: later.id,
  });
  await buildProduct(app.build, { org_id: tidewater.id, name: 'Quillfeather of another' });
});
afterAll(() => app.close());

const search = (input: Parameters<typeof app.as.viewer.ok<'org.search'>>[1]) =>
  app.as.viewer.ok('org.search', input);

test('finds each kind, the best title first, with the screen that opens it', async () => {
  const { hits, counts, total } = await search({ words: 'quillfeather' });
  expect(total).toBe(7);
  expect(counts).toEqual([
    { kind: 'product', count: 1 },
    { kind: 'task', count: 2 },
    { kind: 'draft', count: 1 },
    { kind: 'lead', count: 1 },
    { kind: 'venue', count: 1 },
    { kind: 'run', count: 1 },
  ]);
  expect(hits.map(({ id }) => id)).toEqual([
    ids.product,
    ids.later,
    ids.venue,
    ids.run,
    ids.task,
    ids.draft,
    ids.lead,
  ]);
  const of = (id: string | undefined) => hits.find((hit) => hit.id === id);
  expect(of(ids.product)).toMatchObject({
    title: 'Quillfeather Pad',
    detail: 'pad',
    open: { screen: 'ProductOverview', params: { product: 'pad' } },
    product: { id: product_id, key: 'pad', name: 'Quillfeather Pad' },
  });
  expect(of(ids.task)?.open).toEqual({ screen: 'Main', params: { product: 'pad', group: 'by_hand' } });
  expect(of(ids.later)?.open).toEqual({
    screen: 'Calendar',
    params: { product: 'pad', from: '2027-01-12' },
  });
  expect(of(ids.lead)).toMatchObject({ title: 'Heron Press', product: { key: 'lamp' } });
  expect(of(ids.venue)).toMatchObject({ product: null, detail: 'forum' });
  expect(of(ids.run)).toMatchObject({ title: 'Quillfeather scout', state: 'queued' });
  // Every screen that a hit names is there and has all that its address needs.
  for (const { open } of hits)
    expect(screenPath('main', open.screen, open.params), open.screen).toBeDefined();
});

test('opens a brief as one, and a task in the group of the queue where it waits', async () => {
  const venue = await buildVenue(app.build);
  const brief = await app.build.row('drafts', {
    org_id,
    product_id,
    venue_id: venue.id,
    kind: 'brief',
    text_kind: 'community_post',
    state: 'ready',
    title: 'Marshwort for a forum',
  });
  const waits = (queue_group: string) =>
    buildTask(app.build, {
      org_id,
      product_id,
      title: `Marshwort to ${queue_group}`,
      state: 'needs_person',
      queue_group,
    });
  const [approve, unblock] = [await waits('approve'), await waits('unblock')];
  const { hits } = await search({ words: 'marshwort' });
  expect(hits).toHaveLength(3);
  const opens = (id: string) => hits.find((hit) => hit.id === id)?.open;
  expect(opens(brief.id)).toEqual({ screen: 'Brief', params: { draft: brief.id } });
  expect(opens(approve.id)).toEqual({ screen: 'Main', params: { product: 'pad', group: 'approve' } });
  expect(opens(unblock.id)).toEqual({ screen: 'Main', params: { product: 'pad', group: 'unblock' } });
  for (const { open } of hits) expect(screenPath('main', open.screen, open.params)).toBeDefined();
});

test('wants every word, in any order, and takes a sign for itself', async () => {
  expect((await search({ words: 'about reply' })).hits.map(({ id }) => id)).toEqual([ids.task]);
  expect((await search({ words: 'quillfeather nothing' })).total).toBe(0);
  expect((await search({ words: '100%' })).hits.map(({ id }) => id)).toEqual([ids.draft]);
  expect((await search({ words: '%%' })).total).toBe(0);
});

test('finds a record by the beginning of its id, and nobody by their address', async () => {
  expect((await search({ words: ids.lead?.slice(0, 13) ?? '' })).hits.map(({ id }) => id)).toEqual([
    ids.lead,
  ]);
  expect((await search({ words: 'secretbox' })).total).toBe(0);
});

test('keeps to the kinds, the product and the limit it is given', async () => {
  const some = await search({ words: 'quillfeather', kinds: ['task', 'lead'], limit: 1 });
  expect(some.hits).toHaveLength(1);
  expect(some.total).toBe(3);
  const lamp = await search({ words: 'quillfeather', product_id: other });
  expect(lamp.hits.map(({ kind }) => kind)).toEqual(['venue', 'lead']);
  const agent = app.platformAgent('supervisor', { productId: product_id });
  const seen = await agent.ok('org.search', { words: 'quillfeather' });
  expect(seen.hits.map(({ kind }) => kind)).not.toContain('lead');
  expect(seen.total).toBe(6);
});
