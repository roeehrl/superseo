/** The pages that answers cite. Chapter 10 section 5.3. */
import { createTestApp, type TestApp } from '@superseo/api/testing';
import { buildCitedSource, buildVenueListing } from '@superseo/testing/builders/search_answers';
import { buildVenue } from '@superseo/testing/builders/venue';
import { afterAll, beforeAll, describe, expect, test, vi } from 'vitest';
import {
  us as american,
  aProduct,
  aSet,
  askedWindow,
  cites,
  closedRound,
  german,
  named,
  needs,
  org_id,
  released,
  answer as sampleAnswer,
} from './world.ts';

let app: TestApp;
// A window is hundreds of rows, each written on its own.
vi.setConfig({ testTimeout: 30_000 });

beforeAll(async () => {
  app = await createTestApp();
});
afterAll(() => app.close());

type More = Partial<Parameters<typeof buildCitedSource>[1]>;
const source = (product_id: string, path: string, more: More = {}) => {
  const url = `https://${path}`;
  const [host = ''] = path.split('/');
  return buildCitedSource(app.build, { org_id, product_id, url, host, ...more });
};

/** Ten needs. A directory is cited in half of the answers, its second page once, and our page in every tenth need. */
async function cited() {
  const { product, set } = await released(app, 0);
  const ids = await needs(app, product.id, 10);
  const us = await named(app, product.id, 'Ours', true);
  const venue = await buildVenue(app.build, {
    network: `directory-${app.build.next()}`,
    name: 'Tool Directory',
    post_route: 'browser',
  });
  const directory = await source(product.id, 'dir.example/best', {
    kind: 'review_directory',
    names_us: 'no',
    way_in: 'form',
    venue_id: venue.id,
    checked_at: app.build.at(),
  });
  const second = await source(product.id, 'dir.example/second', { kind: 'review_directory' });
  const own = await source(product.id, 'ours.example/guide', {
    kind: 'own_page',
    names_us: 'yes',
    way_in: 'ours',
  });
  const never = await source(product.id, 'never.example/page');
  const { samples } = await askedWindow(app, set, ids, (at, run) => ({
    names: run === 0 ? [us] : [],
    searched: run === 7 ? 'no' : 'yes',
    cites: [
      ...(run < 4
        ? [{ id: directory.id, url: directory.url, host: directory.host, title: 'Ten best tools' }]
        : []),
      // One that no job has sorted yet is found by its address.
      ...(at === 0 && run === 5 ? [{ url: second.url, host: second.host }] : []),
      ...(at === 0 && run === 0 ? [{ id: own.id, url: own.url, host: own.host }] : []),
      ...(at === 1 && run === 6 ? [{ url: 'https://new.example/x', host: 'new.example' }] : []),
    ],
  }));
  return { product, set, ids, venue, directory, second, own, never, samples };
}

describe('sample.source_list', () => {
  test('the share of each source, its kind, whether we are there, and the gaps', async () => {
    const { product, ids, directory, second, own } = await cited();
    const list = (more: Record<string, unknown> = {}) =>
      app.as.viewer.ok('sample.source_list', { product_id: product.id, ...more });
    const all = await list();
    expect(all.items.map(({ id }) => id)).toEqual([directory.id, second.id, own.id]);
    expect(all).toMatchObject({
      total: 3,
      next_cursor: null,
      summary: {
        answers: 80,
        searched: 70,
        from_memory: 10,
        citations: 43,
        sources: 3,
        naming_us: 1,
        // The one page that names us is cited by one answer of the eighty.
        answers_naming_us: { count: 1, base: 80, value: 0.013 },
        own: [
          {
            engine: 'chatgpt',
            name: 'ChatGPT',
            citations: 43,
            ours: 1,
            by_kind: [
              { kind: 'review_directory', citations: 41 },
              { kind: 'own_page', citations: 1 },
              { kind: null, citations: 1 },
            ],
          },
        ],
        unsorted: 1,
      },
    });
    expect(all.items[0]).toMatchObject({
      url: 'https://dir.example/best',
      kind: 'review_directory',
      names_us: 'no',
      venue: { name: 'Tool Directory' },
      count: 40,
      base: 80,
      value: 0.5,
      low: 0.5,
      high: 0.5,
      state: 'ok',
      is_gap: true,
      engines: [{ engine: 'chatgpt', count: 40, base: 80 }],
      site: { pages: 2, count: 41, base: 80 },
    });
    // Not read is no gap, and neither is a page that few answers cite.
    expect(all.items[1]).toMatchObject({ names_us: 'unknown', checked_at: null, count: 1, is_gap: false });
    const answer = await app.as.viewer.call('sample.source_list', { product_id: product.id });
    expect(answer).toMatchObject({
      outside: [{ source: `cited_source:${directory.id}`, text: 'Ten best tools' }],
    });
    expect(JSON.stringify(all)).not.toContain('Ten best tools');

    const found = async (more: Record<string, unknown>) => (await list(more)).items.map(({ id }) => id);
    expect(await found({ gaps_only: true })).toEqual([directory.id]);
    expect(await found({ kind: 'own_page' })).toEqual([own.id]);
    expect(await found({ names_us: 'unknown' })).toEqual([second.id]);
    expect(await found({ way_in: 'form' })).toEqual([directory.id]);
    expect(await found({ search: 'SECOND' })).toEqual([second.id]);
    expect(await found({ engine: 'gemini' })).toEqual([]);
    expect(await found({ window: 'prev' })).toEqual([]);
    const onePrompt = await list({ prompt_id: ids[1] });
    expect(onePrompt.items).toMatchObject([{ id: directory.id, count: 4, base: 8, value: 0.5 }]);

    const first = await list({ limit: 2 });
    expect(first.items).toHaveLength(2);
    expect(await found({ limit: 2, cursor: first.next_cursor })).toEqual([own.id]);
    expect(
      await app.as.viewer.refused('sample.source_list', { product_id: product.id, cursor: 'x' }),
    ).toMatchObject({ field: 'cursor' });
    const other = await aProduct(app);
    expect(
      await app.as.viewer.refused('sample.source_list', { product_id: other.id, prompt_id: ids[0] }),
    ).toMatchObject({ field: 'prompt_id' });

    const file = await app.as.member.ok('sample.source_export', { product_id: product.id });
    expect(file).toMatchObject({ row_count: 3, content_type: 'text/csv; charset=utf-8' });
    const as = await app.as.member.ok('sample.source_export', {
      product_id: product.id,
      format: 'json',
      gaps_only: true,
    });
    expect(as).toMatchObject({ row_count: 1, content_type: 'application/json' });
    // What the person opens is the table that was on the screen.
    const text = async ({ link }: { link: string }) => (await app.fakes.files.fetch(link)).text();
    const lines = (await text(file)).trim().split(/\r?\n/);
    expect(lines).toHaveLength(4);
    const columns = lines[0]?.replace(/^\uFEFF/, '').split(',') ?? [];
    expect(columns).toEqual(
      expect.arrayContaining([
        'id',
        'url',
        'host',
        'kind',
        'names_us',
        'answers_citing',
        'answers',
        'is_gap',
      ]),
    );
    const cells = lines[1]?.split(',') ?? [];
    const cell = (column: string) => cells[columns.indexOf(column)];
    expect(['id', 'url', 'kind', 'names_us', 'answers_citing', 'answers', 'is_gap'].map(cell)).toEqual([
      directory.id,
      'https://dir.example/best',
      'review_directory',
      'no',
      '40',
      '80',
      'true',
    ]);
    const rows = JSON.parse(await text(as)) as Record<string, unknown>[];
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      id: directory.id,
      url: 'https://dir.example/best',
      answers_citing: 40,
      answers: 80,
      answers_chatgpt: 40,
      is_gap: true,
    });
    expect(Object.keys(rows[0] ?? {})).toEqual(columns);
  });
});

test('each country has the sources of its own answers', async () => {
  const { product, set, ids } = await released(app, 1);
  const abroad = await aSet(app, product.id, ids, { setting: JSON.stringify(german), state: 'released' });
  const page = await source(product.id, 'both.example/page');
  const cites = [{ id: page.id, url: page.url, host: page.host }];
  await askedWindow(app, set, ids, () => ({ cites }));
  await askedWindow(app, abroad, ids, (_, run) => ({ country: 'DE', cites: run < 2 ? cites : [] }));
  for (const [setting, count] of [
    [american, 8],
    [german, 2],
  ] as const) {
    const { items } = await app.as.viewer.ok('sample.source_list', { product_id: product.id, setting });
    expect(items).toMatchObject([{ id: page.id, count, base: 8 }]);
    const one = await app.as.viewer.ok('sample.source_get', { source_id: page.id, setting });
    expect(one.source).toMatchObject({ count, base: 8 });
    expect(one.answers).toHaveLength(count);
  }
});

test('readCiting keeps cloud and runner citation counts separate by place', async () => {
  const { readCiting } = await import('../../../../src/domain/samples/sources.ts');
  const { product, set, ids } = await released(app, 1);
  const [promptId = ''] = ids;
  const page = await source(product.id, 'places.example/guide');
  const round = await closedRound(app, set, 4);
  const cloudSample = await sampleAnswer(app, product.id, {
    prompt_id: promptId,
    round_id: round.id,
    place: 'cloud',
  });
  await cites(app, cloudSample, [{ id: page.id, url: page.url, host: page.host }]);
  const runnerSample1 = await sampleAnswer(app, product.id, {
    prompt_id: promptId,
    round_id: round.id,
    place: 'runner',
  });
  const runnerSample2 = await sampleAnswer(app, product.id, {
    prompt_id: promptId,
    round_id: round.id,
    place: 'runner',
  });
  await cites(app, runnerSample1, [{ id: page.id, url: page.url, host: page.host }]);
  await cites(app, runnerSample2, [{ id: page.id, url: page.url, host: page.host }]);
  const citing = await app.owner.transaction({ kind: 'job', app: 'app' }, async (trx) =>
    readCiting(
      { trx, orgId: org_id } as Parameters<typeof readCiting>[0],
      {
        product_id: product.id,
        setting: american,
        rounds: { ids: [round.id], from: '2027-01-01', to: '2027-01-12', isNewest: true, versions: [1] },
      },
      'id',
    ),
  );
  const cells = citing.get(page.id);
  expect(cells?.get(`${promptId} chatgpt cloud`)).toBe(1);
  expect(cells?.get(`${promptId} chatgpt runner`)).toBe(2);
});

describe('sample.source_get', () => {
  test('the source with the answers that cite it and the way in', async () => {
    const { product, venue, directory, own, never } = await cited();
    await buildVenueListing(app.build, {
      org_id,
      product_id: product.id,
      venue_id: venue.id,
      state: 'submitted',
    });
    const shown = await app.as.viewer.ok('sample.source_get', { source_id: directory.id });
    expect(shown).toMatchObject({
      source: { id: directory.id, count: 40, is_gap: true },
      way_in: {
        way: 'form',
        task_kind: 'communities.directory_submission',
        text_tiers: ['draft_ok'],
        venue: { id: venue.id, name: 'Tool Directory' },
        listing: { state: 'submitted', url: null },
      },
    });
    expect(shown.prompts).toHaveLength(10);
    expect(shown.prompts[0]).toMatchObject({ count: 4, base: 8 });
    expect(shown.answers).toHaveLength(40);
    expect(shown.answers[0]).toMatchObject({ engine: 'chatgpt', engine_name: 'ChatGPT', position: 1 });
    expect((await app.as.viewer.ok('sample.source_get', { source_id: own.id })).way_in).toMatchObject({
      task_kind: 'search.page_refresh',
      routes: ['pull_request'],
      venue: null,
      listing: null,
    });
    expect(await app.as.viewer.ok('sample.source_get', { source_id: never.id })).toMatchObject({
      source: { count: 0, base: 80 },
      way_in: { way: 'none', task_kind: null, routes: [] },
      prompts: [],
      answers: [],
    });
  });

  test.each([
    [{ kind: 'list_article', way_in: 'author' }, 'answers.author_ask'],
    [{ kind: 'community_thread', way_in: 'thread' }, 'communities.community_reply'],
    [{ kind: 'list_article', way_in: 'pull_request' }, 'oss.list_submission'],
    [{ kind: 'other_product' }, 'search.comparison_page'],
    [{ kind: 'documentation' }, 'search.page_new'],
    [{ kind: 'video' }, 'answers.demo_video'],
    [{ kind: 'list_article', way_in: 'author', names_us: 'yes' }, null],
  ])('the way into %o', async (more, task_kind) => {
    const product = await aProduct(app);
    const { id } = await source(product.id, `some.example/${app.build.next()}`, more);
    const { way_in, source: shown } = await app.as.viewer.ok('sample.source_get', { source_id: id });
    expect(way_in.task_kind).toBe(task_kind);
    expect(shown).toMatchObject({ state: 'no_answers', base: 0, value: null, is_gap: false });
  });
});

describe('sample.source_check', () => {
  test('queues the reading, and the source keeps what it said', async () => {
    const product = await aProduct(app);
    const { id } = await source(product.id, 'read.example/page', {
      names_us: 'no',
      checked_at: app.build.at(),
    });
    expect(await app.as.member.ok('sample.source_check', { source_id: id })).toMatchObject({
      reading: 'queued',
      names_us: 'no',
    });
    expect(app.fakes.jobs.of('sample.read_source').at(-1)).toMatchObject({
      payload: { org_id, cited_source_id: id },
      key: `sample.read_source:${id}`,
    });
    expect(await app.as.member.refused('sample.source_check', { source_id: org_id })).toMatchObject({
      reason: 'not_found',
    });
    const other = await aProduct(app);
    const agent = app.platformAgent('supervisor', { productId: other.id });
    expect(await agent.refused('sample.source_get', { source_id: id })).toMatchObject({ reason: 'scope' });
    await app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
      trx.updateTable('products').set({ state: 'archived' }).where('id', '=', product.id).execute(),
    );
    const queued = app.fakes.jobs.of('sample.read_source').length;
    expect(await app.as.member.refused('sample.source_check', { source_id: id })).toMatchObject({
      reason: 'state',
      next: { operation: 'product.restore' },
    });
    expect(app.fakes.jobs.of('sample.read_source')).toHaveLength(queued);
  });
});
