import { codonic, people } from '@superseo/api/testing';
import { buildPlacement } from '@superseo/testing/builders/draft';
import { buildAnnotation } from '@superseo/testing/builders/measurement';
import { buildTask } from '@superseo/testing/builders/plans';
import { buildProduct } from '@superseo/testing/builders/product';
import {
  buildAudit,
  buildAuditFinding,
  buildPageSet,
  buildQueryGroup,
  buildSearchQuery,
  buildSearchRow,
  buildSitePage,
} from '@superseo/testing/builders/search_answers';
import { buildVenue } from '@superseo/testing/builders/venue';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { buildChange, createSourceWorld, type SourceWorld } from './world.ts';

const org_id = codonic.id;
const missing = '00000000-0000-4000-8000-000000000001';
const site = 'https://pad.dev';
let app: SourceWorld['app'];
let pad: string;
let other: string;
let guide: string;
let home: string;
let quiet: string;
let group: string;
beforeAll(async () => {
  app = (await createSourceWorld()).app;
  pad = (await buildProduct(app.build, { org_id, key: 'pad' })).id;
  other = (await buildProduct(app.build, { org_id, key: 'other' })).id;
  const of = { org_id, product_id: pad };
  group = (await buildQueryGroup(app.build, { ...of, label: 'Open large files', intent: 'task' })).id;
  guide = (
    await buildSitePage(app.build, {
      ...of,
      url: `${site}/guide`,
      title: 'Large files',
      kind: 'guide',
      state: 'needs_refresh',
      state_reason: 'Its clicks fell',
      query_group_id: group,
      index_state: 'Submitted and indexed',
      index_checked_at: app.build.at(),
    })
  ).id;
  home = (await buildSitePage(app.build, { ...of, url: site, kind: 'home', left_alone: true })).id;
  quiet = (
    await buildSitePage(app.build, {
      ...of,
      url: `${site}/quiet`,
      query_group_id: group,
      index_state: 'Crawled - currently not indexed',
    })
  ).id;
  await app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
    trx.updateTable('query_groups').set({ page_id: guide }).where('id', '=', group).execute(),
  );
  // The clock stands at 12 January 2027. The last final day is the 9th, so 28 days begin on 13 December.
  const day = (date: string, page: string | null, clicks: number, impressions: number, more: object = {}) =>
    buildSearchRow(app.build, {
      ...of,
      date,
      page,
      query: null,
      clicks,
      impressions,
      position: 4,
      data_state: 'final',
      ...more,
    });
  await day('2027-01-09', `${site}/guide`, 10, 100, { position: 2 });
  await day('2026-12-13', `${site}/guide`, 5, 300, { position: 6 });
  await day('2026-12-12', `${site}/guide`, 40, 50);
  await day('2027-01-11', `${site}/guide`, 900, 900, { data_state: 'fresh' });
  await day('2027-01-09', site, 3, 60);
  await day('2027-01-09', `${site}/guide`, 7, 80, { country: 'deu' });
  await day('2027-01-09', `${site}/guide`, 7, 80, { scope: 'generative_ai', position: null });
  await day('2027-01-09', `${site}/guide`, 70, 80, { source: 'bing' });
  const query = (text: string, clicks: number) =>
    day('2027-01-09', `${site}/guide`, clicks, 40, { query: text });
  await query('open big file', 6);
  await query('fastest editor', 1);
  await buildSearchQuery(app.build, { ...of, text: 'open big file', group_id: group });
  await buildSearchQuery(app.build, { ...of, text: 'never shown', group_id: group });
});
afterAll(() => app.close());

describe('source.page_list', () => {
  const list = (input: object = {}) => app.as.viewer.ok('source.page_list', { product_id: pad, ...input });

  test('gives each page its kind, state, index state and the numbers of the window, most clicks first', async () => {
    const pages = await list();
    expect(pages.window).toEqual({
      from: '2026-12-13',
      to: '2027-01-09',
      previous_from: '2026-11-15',
      previous_to: '2026-12-12',
    });
    expect(pages.items.map(({ id }) => id)).toEqual([guide, home, quiet]);
    expect(pages.totals).toEqual({ pages: 3, indexed: 1, clicks: 18 });
    expect(pages.items[0]).toMatchObject({
      url: `${site}/guide`,
      title: 'Large files',
      kind: 'guide',
      state: 'needs_refresh',
      state_reason: 'Its clicks fell',
      index: { state: 'Submitted and indexed', is_indexed: true },
      query_group: { id: group, label: 'Open large files', is_the_answer: true },
      numbers: { clicks: 15, impressions: 400, click_rate: 0.0375, position: 5 },
      previous_numbers: { clicks: 40, impressions: 50, click_rate: null, position: null },
      queries: 2,
      open_findings: 0,
    });
    expect(pages.items[1]).toMatchObject({
      left_alone: true,
      index: { state: null, is_indexed: null },
      numbers: { clicks: 3, impressions: 60, click_rate: null, position: null },
      previous_numbers: null,
    });
    expect(pages.items[2]).toMatchObject({
      numbers: null,
      queries: 0,
      index: { is_indexed: false },
      query_group: { is_the_answer: false },
    });
  });

  test('counts another window', async () => {
    expect((await list({ window: 'prev' })).items[0]?.numbers).toMatchObject({ clicks: 40 });
    const longer = await list({ window: '6w' });
    expect(longer.window).toMatchObject({ from: '2026-11-29', to: '2027-01-09' });
    expect(longer.items[0]?.numbers).toMatchObject({ clicks: 55, impressions: 450 });
    expect((await list({ window: '3m' })).window?.from).toBe('2026-10-11');
    expect((await list({ window: '16m' })).window?.from).toBe('2025-09-10');
  });

  test('filters, and goes on after the last page of the page before', async () => {
    const set = await buildPageSet(app.build, { org_id, product_id: pad });
    const ids = async (input: object) => (await list(input)).items.map(({ id }) => id);
    expect(await ids({ kinds: ['guide'] })).toEqual([guide]);
    expect(await ids({ states: ['new'] })).toEqual([home, quiet]);
    expect(await ids({ left_alone: false })).toEqual([guide, quiet]);
    expect(await ids({ query_group_id: group })).toEqual([guide, quiet]);
    expect(await ids({ page_set_id: set.id })).toEqual([]);
    const first = await list({ limit: 2 });
    expect(first.items.map(({ id }) => id)).toEqual([guide, home]);
    expect(first.totals, 'of all, and not of this part').toEqual({ pages: 3, indexed: 1, clicks: 18 });
    expect((await list({ left_alone: false })).totals).toEqual({ pages: 2, indexed: 1, clicks: 15 });
    const second = await list({ limit: 2, cursor: first.next_cursor });
    expect(second).toMatchObject({ items: [{ id: quiet }], next_cursor: null });
    expect(await app.as.viewer.refused('source.page_list', { product_id: pad, cursor: 'x' })).toMatchObject({
      reason: 'invalid',
      field: 'cursor',
    });
    for (const more of [{ product_id: missing }, { page_set_id: missing }, { query_group_id: missing }]) {
      expect(await app.as.viewer.refused('source.page_list', { product_id: pad, ...more })).toMatchObject({
        reason: 'not_found',
      });
    }
  });

  test('reads Bing for a product that has only Bing, and has no window with neither', async () => {
    const product = (await buildProduct(app.build, { org_id })).id;
    const of = { org_id, product_id: product };
    const page = await buildSitePage(app.build, { ...of });
    const read = () => app.as.viewer.ok('source.page_list', { product_id: product });
    expect(await read()).toMatchObject({
      window: null,
      items: [{ id: page.id, numbers: null, pull_request: null }],
      totals: { pages: 1, clicks: null },
    });
    const values = { ...of, source: 'bing', page: page.url, query: null, clicks: 2, impressions: 9 };
    await buildSearchRow(app.build, { ...values, date: '2027-01-08' });
    expect((await read()).window, 'no day is final').toBeNull();
    await buildSearchRow(app.build, { ...values, date: '2027-01-07', data_state: 'final' });
    expect(await read()).toMatchObject({ window: { to: '2027-01-07' }, items: [{ numbers: { clicks: 2 } }] });
  });

  test('an agent of one product sees no page of another', async () => {
    const foreign = await buildSitePage(app.build, { org_id, product_id: other });
    const agent = app.platformAgent('supervisor', { productId: pad });
    expect((await agent.ok('source.page_list', { product_id: pad })).items).toHaveLength(3);
    expect(await agent.refused('source.page_get', { page_id: foreign.id })).toMatchObject({
      reason: 'scope',
    });
    expect(await agent.refused('source.page_list', { product_id: other })).toMatchObject({ reason: 'scope' });
  });
});

describe('source.page_get', () => {
  test('gives the page with its windows, its history, its findings and its query group', async () => {
    const of = { org_id, product_id: pad };
    const url = `${site}/told`;
    const page = await buildSitePage(app.build, {
      ...of,
      url,
      content_changed_at: app.build.at(-50_000_000),
      last_crawled_at: app.build.at(-40_000_000),
    });
    const task = await buildTask(app.build, of);
    const audit = await buildAudit(app.build, of);
    const finding = await buildAuditFinding(app.build, {
      ...of,
      audit_id: audit.id,
      page_id: page.id,
      check: 'titles',
      task_id: task.id,
      first_failed_at: app.build.at(-30_000_000),
    });
    const pull = await buildPlacement(app.build, {
      ...of,
      venue_id: (await buildVenue(app.build)).id,
      task_id: task.id,
      route: 'pull_request',
      pr_number: 12,
      state: 'live',
      verified_by: 'listener',
      posted_at: app.build.at(-20_000_000),
      live_verified_at: app.build.at(-10_000_000),
    });
    const mark = await buildAnnotation(app.build, {
      ...of,
      subject: url,
      starts_on: '2027-01-02',
      note: 'The menu was redesigned',
      created_by: people.lin.membershipId,
    });
    await buildAnnotation(app.build, { ...of, subject: `${site}/another`, note: 'Elsewhere' });
    await app.as.member.ok('source.page_update', { page_id: page.id, kind: 'guide' });

    const got = await app.as.viewer.ok('source.page_get', { page_id: page.id });
    expect(got.page).toMatchObject({ id: page.id, open_findings: 1 });
    expect(got.findings).toMatchObject([{ id: finding.id, check: 'titles' }]);
    expect(got.query_group).toBeNull();
    expect(got.windows).toEqual([]);
    expect(got.history.map(({ kind, record_id }) => [kind, record_id])).toEqual([
      ['updated', null],
      ['change_live', pull.id],
      ['pull_request_opened', pull.id],
      ['finding', finding.id],
      ['crawled', null],
      ['content_changed', null],
      ['annotation', mark.id],
    ]);
    expect(got.history[0]).toMatchObject({ what: 'Its settings were changed.', by: { name: 'Lin Wei' } });
    expect(got.history.at(-1)).toMatchObject({ what: 'The menu was redesigned', by: { name: 'Lin Wei' } });
  });

  test('has the pull requests that changed the page, by its file, by its address and by a finding', async () => {
    const product_id = (await buildProduct(app.build, { org_id })).id;
    const of = { org_id, product_id };
    const page = await buildSitePage(app.build, { ...of, url: `${site}/a/`, repo_path: 'content/a.md' });
    const another = await buildSitePage(app.build, { ...of, url: `${site}/b`, repo_path: 'content/b.md' });
    const made = async (pr_number: number, file: object, pr_state = 'merged') => {
      const files = [{ before: 'A', after: 'B', ...file }];
      const { version_id, venue_id } = await buildChange(app, { product_id }, { files });
      return buildPlacement(app.build, {
        ...of,
        venue_id,
        route: 'pull_request',
        draft_version_id: version_id,
        pr_number,
        pr_state,
        posted_at: app.build.at(pr_number * 60_000),
      });
    };
    const byFile = await made(1, { path: 'content/a.md' });
    const byAddress = await made(2, { path: 'data/a.json', url: `${site}/a` }, 'open');
    await made(3, { path: 'content/c.md' });
    const got = await app.as.viewer.ok('source.page_get', { page_id: page.id });
    expect(got.history.map(({ kind, record_id }) => [kind, record_id])).toEqual([
      ['pull_request_opened', byAddress.id],
      ['pull_request_opened', byFile.id],
    ]);
    const { items } = await app.as.viewer.ok('source.page_list', { product_id });
    const pulls = new Map(items.map(({ id, pull_request }) => [id, pull_request]));
    expect(pulls.get(page.id)).toEqual({
      placement_id: byAddress.id,
      number: 2,
      state: 'open',
      url: byAddress.url,
    });
    expect(pulls.get(another.id)).toBeNull();
  });

  test('puts the queries of the group outside, and never in the data', async () => {
    const answer = await app.as.viewer.call('source.page_get', { page_id: guide });
    if (answer.status !== 'ok') throw new Error('It was refused');
    expect(answer.data.query_group).toEqual({
      id: group,
      label: 'Open large files',
      intent: 'task',
      branded: false,
      page_id: guide,
      queries: 2,
      other_page_ids: [quiet],
    });
    expect(answer.outside).toMatchObject([
      { from: 'Google Search Console', text: 'open big file\t6 clicks\t40 impressions' },
    ]);
    expect(JSON.stringify(answer.data)).not.toContain('open big file');
    expect(answer.data.windows).toMatchObject([
      { from: '2026-12-13', to: '2027-01-09', numbers: { clicks: 15 } },
      { from: '2026-11-15', to: '2026-12-12', numbers: { clicks: 40 } },
    ]);
    expect(await app.as.viewer.refused('source.page_get', { page_id: missing })).toMatchObject({
      reason: 'not_found',
    });
  });
});

describe('source.page_update', () => {
  const of = () => ({ org_id, product_id: pad });
  const update = (input: object) => app.as.member.ok('source.page_update', input as { page_id: string });
  const refused = (input: object) => app.as.member.refused('source.page_update', input);

  test('sets the kind, the file and the mark, and says what changed', async () => {
    const page = await buildSitePage(app.build, of());
    const input = { page_id: page.id, kind: 'docs', repo_path: 'content/docs/a.md', left_alone: true };
    expect(await update(input)).toMatchObject({
      kind: 'docs',
      repo_path: 'content/docs/a.md',
      left_alone: true,
      state: 'new',
    });
    expect((await app.audit('source.page_update')).at(-1)).toMatchObject({
      record_id: page.id,
      details: { changed: ['kind', 'repo_path', 'left_alone'] },
    });
    const events = (await app.events()).length;
    await update(input);
    expect(await app.events()).toHaveLength(events);
    expect(await update({ page_id: page.id, repo_path: null })).toMatchObject({ repo_path: null });
  });

  test('a page that leaves its group is no longer the answer to it', async () => {
    const [from, to] = [await buildQueryGroup(app.build, of()), await buildQueryGroup(app.build, of())];
    const page = await buildSitePage(app.build, { ...of(), query_group_id: from.id });
    await app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
      trx.updateTable('query_groups').set({ page_id: page.id }).where('id', '=', from.id).execute(),
    );
    expect(await update({ page_id: page.id, query_group_id: to.id })).toMatchObject({
      query_group: { id: to.id, is_the_answer: false },
    });
    expect((await app.find('query_groups', from.id))?.page_id).toBeNull();
    expect(await update({ page_id: page.id, query_group_id: null })).toMatchObject({ query_group: null });
  });

  test('refuses nothing, a wrong file, a group of another product, and a member of no set', async () => {
    const page = await buildSitePage(app.build, of());
    const foreign = await buildQueryGroup(app.build, { org_id, product_id: other });
    expect(await refused({ page_id: page.id })).toMatchObject({ reason: 'invalid', field: 'kind' });
    expect(await refused({ page_id: page.id, repo_path: '../x' })).toMatchObject({ reason: 'invalid' });
    expect(await refused({ page_id: page.id, query_group_id: foreign.id })).toMatchObject({
      reason: 'invalid',
      field: 'query_group_id',
    });
    expect(await refused({ page_id: page.id, query_group_id: missing })).toMatchObject({
      reason: 'not_found',
    });
    expect(await refused({ page_id: page.id, kind: 'set_member' })).toMatchObject({ field: 'kind' });
    expect(await refused({ page_id: missing, left_alone: true })).toMatchObject({ reason: 'not_found' });
    const set = await buildPageSet(app.build, of());
    const member = await buildSitePage(app.build, { ...of(), page_set_id: set.id });
    expect(await update({ page_id: member.id, kind: 'set_member' })).toMatchObject({ kind: 'set_member' });
  });
});

describe('source.page_set_list', () => {
  test('gives the dataset, the state, the kill rule, the review and the pages, by state and in pages', async () => {
    const product = (await buildProduct(app.build, { org_id, key: 'sets' })).id;
    const of = { org_id, product_id: product };
    const proposed = await buildPageSet(app.build, { ...of, created_at: app.build.at(-2000) });
    const grown = await buildPageSet(app.build, {
      ...of,
      name: 'File formats',
      dataset_source: 'formats.csv',
      required_fields: ['name', 'extension'],
      completeness_min: 0.9,
      kill_rule: 'Retire it when none is indexed after 8 weeks',
      state: 'expanding',
      pilot_size: 30,
      pilot_started_at: app.build.at(-5000),
      pilot_reviewed_at: app.build.at(-3000),
      pilot_reviewed_by: people.lin.membershipId,
      pilot_review: 'All thirty read well',
    });
    const page = (values: object) =>
      buildSitePage(app.build, { ...of, page_set_id: grown.id, kind: 'set_member', ...values });
    await page({ index_state: 'Indexed, not submitted in sitemap' });
    await page({ index_state: 'Discovered - currently not indexed' });
    await page({ state: 'retired' });
    await page({ kind: 'guide' });

    const list = (input: object = {}) =>
      app.as.viewer.ok('source.page_set_list', { product_id: product, ...input });
    const all = await list();
    expect(all.items.map(({ id }) => id)).toEqual([grown.id, proposed.id]);
    expect(all.items[0]).toMatchObject({
      name: 'File formats',
      dataset_source: 'formats.csv',
      required_fields: ['name', 'extension'],
      completeness_min: 0.9,
      state: 'expanding',
      kill_rule: 'Retire it when none is indexed after 8 weeks',
      pilot: { size: 30, reviewed: { by: { name: 'Lin Wei' }, review: 'All thirty read well' } },
      pages: { total: 4, indexed: 1, retired: 1 },
    });
    expect(all.items[1]).toMatchObject({ pilot: { started_at: null, reviewed: null }, pages: { total: 0 } });
    expect((await list({ states: ['proposed'] })).items.map(({ id }) => id)).toEqual([proposed.id]);
    const first = await list({ limit: 1 });
    expect(await list({ limit: 1, cursor: first.next_cursor })).toMatchObject({
      items: [{ id: proposed.id }],
      next_cursor: null,
    });
    const agent = app.platformAgent('supervisor', { productId: pad });
    expect((await agent.ok('source.page_set_list', {})).items.map(({ id }) => id)).not.toContain(grown.id);
  });
});
