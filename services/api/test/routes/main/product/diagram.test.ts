/** `product.diagram_get`: the five drawings of a product. Chapter 18b section 2.6. */
import { codonic, createTestApp, type TestApp } from '@superseo/api/testing';
import { buildDraft, buildPlacement } from '@superseo/testing/builders/draft';
import { buildLead } from '@superseo/testing/builders/outreach';
import { buildPlan, buildPlanItem, buildTask } from '@superseo/testing/builders/plans';
import { buildAudience, buildProduct, buildProductSource } from '@superseo/testing/builders/product';
import {
  buildCitedSource,
  buildQueryGroup,
  buildSearchQuery,
  buildSearchRow,
  buildSitePage,
} from '@superseo/testing/builders/search_answers';
import { buildAccount, buildProductVenue, buildVenue } from '@superseo/testing/builders/venue';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';

let app: TestApp;
const org_id = codonic.id;
const missing = '00000000-0000-4000-8000-000000000001';
beforeAll(async () => {
  app = await createTestApp();
});
afterAll(() => app.close());

const made = async (values: { type?: string } = {}) => {
  const product = await buildProduct(app.build, { org_id, type: 'appliance', ...values });
  return { product, of: { org_id, product_id: product.id } };
};
type Drawn = Awaited<ReturnType<typeof draw>>;
const draw = (
  product_id: string,
  diagram: 'strategy' | 'flow' | 'relationships' | 'keywords' | 'communities',
) => app.as.viewer.ok('product.diagram_get', { product_id, diagram });
const titled = (drawing: Drawn, title: string) => {
  const node = drawing.nodes.find((one) => one.title === title);
  if (node === undefined) throw new Error(`No node "${title}" among ${drawing.nodes.map((n) => n.title)}`);
  return node;
};
const joined = (drawing: Drawn, from: string, to: string) =>
  drawing.links.find((link) => link.from === from && link.to === to);

describe('strategy', () => {
  test('joins audiences, surfaces, places and the tasks of the week', async () => {
    const { product, of } = await made();
    const audience = await buildAudience(app.build, {
      ...of,
      name: 'Small studios',
      description: '3 to 20 people',
      state: 'confirmed',
    });
    const place = await buildVenue(app.build, {
      name: 'A directory',
      post_route: 'browser',
      text_tier: 'draft_ok',
    });
    const plan = await buildPlan(app.build, of);
    const item = await buildPlanItem(app.build, {
      ...of,
      plan_id: plan.id,
      state: 'accepted',
      surface: 'answers',
      title: 'Be listed',
      audience_id: audience.id,
      venue_id: place.id,
    });
    await buildPlanItem(app.build, { ...of, plan_id: plan.id, surface: 'search', audience_id: audience.id });
    const cited = await buildCitedSource(app.build, { ...of, venue_id: place.id });
    const waiting = await buildTask(app.build, {
      ...of,
      kind: 'answers.listing_fix',
      state: 'needs_person',
      venue_id: place.id,
      plan_item_id: item.id,
      route: 'browser',
    });
    const held = await buildTask(app.build, {
      ...of,
      kind: 'search.page_refresh',
      state: 'held',
      held_reason: '3 facts to confirm',
      due_date: '2027-01-15',
    });
    const nextWeek = await buildTask(app.build, { ...of, due_date: '2027-01-18' });
    await buildTask(app.build, { ...of, state: 'cancelled' });

    const drawing = await draw(product.id, 'strategy');
    expect(drawing).toMatchObject({
      has_plan: true,
      week: { from: '2027-01-11', to: '2027-01-17' },
      columns: [
        { id: 'audiences', nodes: 1 },
        { id: 'surfaces', nodes: 5 },
        { id: 'places', nodes: 1 },
        { id: 'tasks', nodes: 2 },
      ],
    });
    const answers = titled(drawing, 'AI answers');
    const search = titled(drawing, 'Search');
    expect(joined(drawing, audience.id, answers.id)).toBeDefined();
    // The proposed item is not in the plan yet.
    expect(joined(drawing, audience.id, search.id)).toBeUndefined();
    expect(joined(drawing, answers.id, place.id)).toBeDefined();
    expect(joined(drawing, place.id, waiting.id)).toMatchObject({ tone: 'person' });
    expect(joined(drawing, search.id, held.id)).toMatchObject({ dashed: true });
    expect(drawing.nodes.find(({ id }) => id === held.id)).toMatchObject({
      state: 'held',
      detail: 'Fri 15 Jan. Held: 3 facts to confirm',
    });
    expect(drawing.nodes.find(({ id }) => id === waiting.id)).toMatchObject({
      state: 'waits_for_person',
      route: 'browser',
    });
    // Nothing is connected, so the surface says so and shows no zero.
    expect(search).toMatchObject({ not_connected: true });
    expect(search.detail).not.toContain('0');
    expect(drawing.missing.map(({ part }) => part)).toContain('Search');

    const chosen = await app.as.viewer.ok('product.diagram_get', {
      product_id: product.id,
      node: place.id,
    });
    expect(chosen.chosen).toMatchObject({
      node_id: place.id,
      plan_items: [{ id: item.id, title: 'Be listed', state: 'accepted' }],
      sources: [{ kind: 'cited_source', id: cited.id, url: cited.url }],
    });
    // A surface keeps its id from call to call, so it can stand in the address.
    const surface = await app.as.viewer.ok('product.diagram_get', {
      product_id: product.id,
      node: search.id,
    });
    expect(surface.chosen?.numbers.map(({ metric }) => metric)).toEqual([
      'search.clicks',
      'search.impressions',
    ]);
    const later = await app.as.viewer.ok('product.diagram_get', {
      product_id: product.id,
      week: '2027-01-20',
    });
    expect(later.nodes.filter(({ column }) => column === 'tasks').map(({ id }) => id)).toEqual([nextWeek.id]);
  });

  test('says that there is no plan, and refuses a node that is not in the drawing', async () => {
    const { product } = await made();
    expect(await draw(product.id, 'strategy')).toMatchObject({ has_plan: false, chosen: null });
    expect(
      await app.as.viewer.refused('product.diagram_get', { product_id: product.id, node: missing }),
    ).toMatchObject({ reason: 'not_found' });
  });
});

test('the flow counts the drafts at each step, and names them', async () => {
  const { product, of } = await made();
  const states = [
    'waiting_approval',
    'waiting_approval',
    'sent_back',
    'approved',
    'flagged',
    'ready',
  ] as const;
  const drafts = [];
  for (const state of states) {
    const { draft } = await buildDraft(app.build, of);
    await app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
      trx.updateTable('drafts').set({ state }).where('id', '=', draft.id).execute(),
    );
    drafts.push(draft.id);
  }
  const venue = await buildVenue(app.build);
  await buildPlacement(app.build, {
    ...of,
    venue_id: venue.id,
    state: 'live',
    live_verified_at: app.build.at(),
    verified_by: 'listener',
  });
  await buildPlacement(app.build, { ...of, venue_id: venue.id });
  const drawing = await draw(product.id, 'flow');
  const holds = Object.fromEntries(drawing.nodes.map(({ title, holds: n }) => [title, n]));
  expect(holds).toEqual({
    Draft: 1,
    Checks: 0,
    'A check says no': 1,
    'Second reader': 0,
    Approve: 2,
    'Sent back': 1,
    Post: 1,
    Live: 1,
  });
  const approve = titled(drawing, 'Approve');
  expect(joined(drawing, approve.id, titled(drawing, 'Sent back').id)).toMatchObject({ tone: 'refused' });
  const { chosen } = await app.as.viewer.ok('product.diagram_get', {
    product_id: product.id,
    diagram: 'flow',
    node: approve.id,
  });
  expect(chosen?.sources.map(({ id }) => id).sort()).toEqual(drafts.slice(0, 2).sort());
});

test('the relationships join the product to what it has, and say how many there are', async () => {
  const { product, of } = await made();
  await buildAudience(app.build, { ...of, name: 'QA leads' });
  await buildLead(app.build, of);
  await buildLead(app.build, of);
  await buildLead(app.build, { ...of, stage: 'qualified' });
  const place = await buildVenue(app.build, { name: 'A forum' });
  const account = await buildAccount(app.build, { org_id, venue_id: place.id, handle: 'dana' });
  await buildProductVenue(app.build, { ...of, venue_id: place.id, account_id: account.id, state: 'active' });
  const cited = await buildCitedSource(app.build, { ...of, venue_id: place.id, names_us: 'no' });
  await buildProductSource(app.build, { ...of, url: 'https://pad.example/docs' });
  const drawing = await draw(product.id, 'relationships');
  const leads = titled(drawing, '3 leads');
  expect(leads).toMatchObject({ holds: 3 });
  expect(joined(drawing, product.id, leads.id)).toBeDefined();
  expect(titled(drawing, 'Found')).toMatchObject({ holds: 2 });
  expect(joined(drawing, titled(drawing, '1 place').id, place.id)).toBeDefined();
  expect(joined(drawing, place.id, account.id)).toMatchObject({ dashed: true });
  expect(joined(drawing, cited.id, place.id)).toBeDefined();
  expect(drawing.nodes.find(({ id }) => id === cited.id)).toMatchObject({
    detail: 'Does not name the product',
  });
  expect(titled(drawing, 'pad.example/docs')).toMatchObject({ detail: 'Not read yet', kind: 'stored' });
});

test('a kind with more than are drawn says so', async () => {
  const { product, of } = await made();
  for (let n = 0; n < 22; n += 1) await buildCitedSource(app.build, of);
  const drawing = await draw(product.id, 'relationships');
  const group = titled(drawing, '22 cited pages');
  expect(group).toMatchObject({ holds: 22, detail: '20 of them are drawn' });
  expect(drawing.links.filter(({ from }) => from === group.id)).toHaveLength(20);
});

describe('keywords', () => {
  test('places each query by its position and impressions, with its words outside', async () => {
    const { product, of } = await made();
    const page = await buildSitePage(app.build, { ...of, url: 'https://pad.example/qa', title: 'The guide' });
    const group = await buildQueryGroup(app.build, { ...of, label: 'Alternatives', page_id: page.id });
    const query = await buildSearchQuery(app.build, {
      ...of,
      text: 'sheetwise alternative',
      group_id: group.id,
    });
    const row = (values: Record<string, unknown>) =>
      buildSearchRow(app.build, { ...of, data_state: 'final', page: page.url, ...values });
    await row({ query: query.text, date: '2027-01-05', clicks: 10, impressions: 300, position: 10 });
    await row({ query: query.text, date: '2027-01-09', clicks: 5, impressions: 100, position: 14 });
    await row({ query: 'rare words', date: '2027-01-09', clicks: 0, impressions: 12, position: 30 });
    await row({ query: query.text, date: '2026-11-20', clicks: 99, impressions: 900, position: 1 });
    const plan = await buildPlan(app.build, of);
    const item = await buildPlanItem(app.build, {
      ...of,
      plan_id: plan.id,
      state: 'running',
      title: 'Refresh it',
    });
    await buildTask(app.build, {
      ...of,
      kind: 'search.page_refresh',
      plan_item_id: item.id,
      record_kind: 'site_page',
      record_id: page.id,
    });

    const answer = await app.as.viewer.call('product.diagram_get', {
      product_id: product.id,
      diagram: 'keywords',
      node: query.id,
    });
    if (answer.status !== 'ok') throw new Error(answer.status);
    const { data, outside } = answer;
    expect(data).toMatchObject({
      window: { from: '2026-12-13', to: '2027-01-09' },
      clusters: [
        { id: group.id, name: 'Alternatives' },
        { id: 'none', name: 'In no group' },
      ],
      missing: [],
    });
    expect(data.nodes[0]).toMatchObject({
      id: query.id,
      title: null,
      kind: 'outside',
      too_small: false,
      keyword: { cluster: group.id, position: 11, impressions: 400, clicks: 15 },
    });
    const rare = data.nodes.find(({ keyword }) => keyword?.impressions === 12);
    expect(rare).toMatchObject({ too_small: true, record: null, title: null });
    expect(data.links).toMatchObject([
      { from: query.id, to: page.id },
      { from: rare?.id, to: page.id },
    ]);
    expect(data.chosen).toMatchObject({
      numbers: [
        { name: 'Position', value: 11, source: 'Google Search Console', as_of: '2027-01-09' },
        { name: 'Impressions', value: 400 },
        { name: 'Clicks', value: 15 },
      ],
      plan_items: [{ id: item.id, title: 'Refresh it' }],
      sources: [{ kind: 'site_page', id: page.id, name: 'The guide' }],
    });
    expect(JSON.stringify(data)).not.toContain('sheetwise');
    expect(outside).toMatchObject([
      { from: 'Google Search Console', source: query.id, text: 'sheetwise alternative' },
      { source: rare?.id, text: 'rare words' },
    ]);
    const old = await app.as.viewer.ok('product.diagram_get', {
      product_id: product.id,
      diagram: 'keywords',
      window: '2026-11-15_2026-11-30',
    });
    expect(old.nodes[0]).toMatchObject({ keyword: { impressions: 900, clicks: 99, position: 1 } });
    const none = await app.as.viewer.ok('product.diagram_get', {
      product_id: product.id,
      diagram: 'keywords',
      window: '2026-11-01_2026-11-05',
    });
    expect(none).toMatchObject({ nodes: [], missing: [{ part: 'Queries' }] });
  });

  test('says that no search engine is connected', async () => {
    const { product } = await made();
    const drawing = await draw(product.id, 'keywords');
    expect(drawing).toMatchObject({ nodes: [], window: null, missing: [{ part: 'Queries' }] });
    expect(drawing.missing[0]?.why).toBeTruthy();
  });
});

test('the communities stand by their fit and by how open they are', async () => {
  const { product, of } = await made();
  await buildProductSource(app.build, { ...of, kind: 'repository', repository: 'Codonic/Pad' });
  const place = async (venue: Record<string, unknown>, own: Record<string, unknown> = {}) => {
    const { id } = await buildVenue(app.build, venue);
    await buildProductVenue(app.build, { ...of, venue_id: id, ...own });
    return id;
  };
  const open = await place(
    { name: 'Open forum', self_promotion: 'welcome' },
    { fit: 0.9, fit_reason: 'Its people ask for it.', state: 'active' },
  );
  const strict = await place({ name: 'Strict forum', self_promotion: 'banned' }, { fit: 0.4 });
  const unread = await place({ name: 'Unread forum' });
  const ours = await place(
    {
      name: 'Our discussions',
      network: 'github-of-pad',
      community: 'codonic/pad',
      self_promotion: 'limited',
    },
    { fit: 1 },
  );
  await buildPlacement(app.build, {
    ...of,
    venue_id: strict,
    state: 'live',
    live_verified_at: app.build.at(),
    verified_by: 'listener',
  });
  const drawing = await draw(product.id, 'communities');
  const spot = (id: string) => drawing.nodes.find((node) => node.id === id)?.community;
  expect(spot(open)).toEqual({ fit: 0.9, openness: 1, taking: 'part' });
  expect(spot(strict)).toEqual({ fit: 0.4, openness: 0, taking: 'part' });
  expect(spot(unread)).toEqual({ fit: null, openness: null, taking: 'none' });
  expect(spot(ours)).toMatchObject({ fit: 1, taking: 'ours' });
  const { chosen } = await app.as.viewer.ok('product.diagram_get', {
    product_id: product.id,
    diagram: 'communities',
    node: strict,
  });
  expect(chosen).toMatchObject({
    numbers: [{ name: 'Placements that are live', value: 1, as_of: '2027-01-12' }],
    sources: [{ kind: 'venue', id: strict }],
  });
  const empty = await made();
  expect((await draw(empty.product.id, 'communities')).missing).toMatchObject([{ part: 'Places' }]);
});
