/** `sample.round_close` and `sample.read_source`, and a whole round from the operation to its figures. Chapter 10. */

import type { AnswerRow } from '@superseo/api/domain/metrics/answers';
import { createTestApp, type TestApp } from '@superseo/api/testing';
import { refuse } from '@superseo/api-contract/ops';
import { buildSample } from '@superseo/testing/builders/measurement';
import { buildAnswerCitation, buildSampleRound } from '@superseo/testing/builders/search_answers';
import { buildVenue } from '@superseo/testing/builders/venue';
import { sql } from 'kysely';
import { afterAll, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';
import { afterNewModels } from '../src/sampling_round_jobs/close.ts';
import { sortSource } from '../src/sampling_round_jobs/sort.ts';
import { createTestWorker, scriptBrowser, type TestWorker } from '../src/testing.ts';
import {
  buildPlaces,
  carry,
  dayMs,
  type Engine,
  engineBrowser,
  hourMs,
  org_id,
  query,
  readerSays,
  released,
  roundsOf,
  runsOf,
  stillSignedIn,
  workUntil,
} from './sampling_round/world.ts';

vi.setConfig({ testTimeout: 60_000, hookTimeout: 120_000 });
let app: TestApp;
let worker: TestWorker;
let venues: Readonly<Record<Engine, string>>;
beforeAll(async () => {
  app = await createTestApp();
  worker = await createTestWorker(app);
  venues = await buildPlaces(app);
});
afterAll(async () => {
  await worker.close();
  await app.close();
});
beforeEach(async () => {
  await worker.pool.query('delete from graphile_worker._private_jobs');
  readerSays(app);
  await query(app, sql`update accounts set removed_at = ${app.clock.now()} where org_id = ${org_id}`);
});
type World = Awaited<ReturnType<typeof released>>;

const openRound = ({ product, set }: World, more: Record<string, unknown> = {}) =>
  buildSampleRound(app.build, {
    org_id,
    product_id: product.id,
    prompt_set_id: set.id,
    state: 'open',
    opened_at: app.clock.now(),
    ...more,
  } as never);
const run = (world: World, round_id: string, more: Record<string, unknown> = {}) =>
  buildSample(app.build, {
    org_id,
    product_id: world.product.id,
    prompt_id: world.prompt_ids[0] ?? '',
    round_id,
    engine: 'chatgpt',
    in_headline: true,
    sampled_at: app.clock.now(),
    setting: JSON.stringify({ country: 'US' }),
    ...(more.state === 'ok'
      ? {
          asked_at: app.clock.now(),
          named: false,
          named_first: false,
          named_by: 'match',
          reader_version: 'answer-reader-1',
        }
      : {}),
    ...more,
  } as never);
const close = async (round_id: string) => {
  await worker.add('sample.round_close', { org_id, round_id }, { key: `sample.round_close:${round_id}` });
  return (await worker.work()).filter(({ kind }) => kind === 'sample.round_close');
};
const only = async (world: World) => (await roundsOf(app, world.product.id)).at(-1);

test('a round that a person asks for goes from the operation to its figures', async () => {
  const world = await released(app, venues, { name: 'Plancheck', runs: 2 });
  const cited = [{ url: 'https://roundup.example/best-plan-checkers', title: 'The 10 best plan checkers' }];
  const engine = engineBrowser(() => ({ text: ['Take Plancheck.'], cited }));
  const browser = scriptBrowser(app, engine.show);
  browser.serve(
    cited[0]?.url ?? '',
    '<title>The 10 best plan checkers</title><p>Sheetwise and Draftline.</p>',
  );
  readerSays(app, {
    products: [
      {
        name: 'Plancheck',
        is_ours: true,
        stance: 'recommended',
        described: 'accurate',
        quote: 'Take Plancheck.',
      },
    ],
    not_on_fact_sheet: [],
  });
  const { round } = await app.as.member.ok('sample.run', { product_id: world.product.id });
  await carry(app, worker, 'sample.round_plan');
  await query(app, sql`update prompt_sets set released_at = ${app.clock.now()} where id = ${world.set.id}`);
  await workUntil(app, worker, browser, 8 * hourMs);
  expect(await roundsOf(app, world.product.id)).toMatchObject([
    { id: round.id, state: 'closed', planned: 2, read: 2, failed: 0 },
  ]);
  expect(await runsOf(app, world.product.id)).toMatchObject([
    { state: 'ok', named: true, named_first: true, in_headline: false },
    { state: 'ok', named: true, named_first: true, in_headline: false },
  ]);
  expect(
    await query(
      app,
      sql`select url, kind, way_in, names_us from cited_sources where product_id = ${world.product.id}`,
    ),
  ).toEqual([{ url: cited[0]?.url, kind: 'list_article', way_in: 'author', names_us: 'no' }]);
  const names = (await app.events())
    .filter(({ product_id }) => product_id === world.product.id)
    .map(({ name }) => name);
  expect(names.filter((name) => name.startsWith('round.'))).toEqual([
    'round.planned',
    'round.opened',
    'round.closed',
  ]);
  // An extra round is in no figure.
  expect(
    await query(app, sql`select id from metric_snapshots where product_id = ${world.product.id}`),
  ).toEqual([]);
  expect((await app.as.viewer.ok('sample.round_get', { round_id: round.id })).round).toMatchObject({
    state: 'closed',
    read: 2,
  });
});

describe('sample.round_close', () => {
  test('a round with runs left goes on, and is closed over them after 48 hours', async () => {
    const world = await released(app, venues);
    const round = await openRound(world);
    await run(world, round.id, { state: 'ok', cost_micros: 5_000 });
    await run(world, round.id);
    await run(world, round.id, { state: 'retrying', failed_reason: 'challenged' });
    expect(await close(round.id)).toMatchObject([{ outcome: 'done' }]);
    expect(await only(world)).toMatchObject({ state: 'open' });
    app.clock.advance(48 * hourMs);
    await close(round.id);
    expect(await only(world)).toMatchObject({
      state: 'closed',
      planned: 3,
      read: 1,
      failed: 2,
      closed_at: app.clock.now(),
    });
    expect(Number((await only(world))?.cost_micros)).toBe(5_000);
    expect((await runsOf(app, world.product.id)).filter(({ state }) => state === 'failed')).toMatchObject([
      { failed_reason: 'timeout' },
      { failed_reason: 'timeout' },
    ]);
    await close(round.id);
    expect(
      (await app.events()).filter(
        ({ name, product_id }) => name === 'round.closed' && product_id === world.product.id,
      ),
    ).toHaveLength(1);
  });

  test('waits for the reader, but not for ever', async () => {
    const world = await released(app, venues);
    const round = await openRound(world);
    await run(world, round.id, {
      state: 'ok',
      reader_version: null,
      named: null,
      named_first: null,
      named_by: null,
    });
    expect(await close(round.id)).toMatchObject([{ outcome: 'waits' }]);
    expect(await only(world)).toMatchObject({ state: 'open' });
    app.clock.advance(3 * hourMs);
    await worker.work();
    expect(await only(world)).toMatchObject({ state: 'closed', read: 1 });
  });

  test('a round that was skipped or not opened yet is left as it is', async () => {
    const world = await released(app, venues);
    const round = await openRound(world, { state: 'skipped', opened_at: null, state_reason: 'budget' });
    await close(round.id);
    expect(await only(world)).toMatchObject({ state: 'skipped' });
  });

  test('sorts the cited pages into sources, and has the ones read that enough answers cite', async () => {
    const world = await released(app, venues);
    await app.build.row('product_sources', {
      org_id,
      product_id: world.product.id,
      kind: 'site',
      url: 'https://www.plan.example/',
    } as never);
    const round = await openRound(world);
    const cites = [
      ['https://plan.example/guide', 40],
      ['https://www.reddit.com/r/architects/comments/1/checkers', 2],
      ['https://rare.example/once', 1],
    ] as const;
    for (let at = 0; at < 40; at += 1) {
      const sample = await run(world, round.id, { state: 'ok' });
      let position = 0;
      for (const [url, count] of cites) {
        if (at >= count) continue;
        position += 1;
        await buildAnswerCitation(app.build, {
          org_id,
          product_id: world.product.id,
          sample_id: sample.id,
          sampled_at: sample.sampled_at,
          url,
          host: new URL(url).hostname,
          position,
        });
      }
    }
    const browser = scriptBrowser(app, () => ({}));
    await close(round.id);
    const sources = await query(
      app,
      sql<{
        id: string;
        url: string;
      }>`select id, url, kind, way_in, names_us, checked_at is not null as checked
        from cited_sources where product_id = ${world.product.id} order by url`,
    );
    expect(sources).toMatchObject([
      { url: cites[0][0], kind: 'own_page', way_in: 'ours', checked: true },
      { url: cites[2][0], kind: 'other', way_in: 'none', checked: false },
      { url: cites[1][0], kind: 'community_thread', way_in: 'thread', checked: true, names_us: 'unknown' },
    ]);
    expect(browser.fetched).not.toContain(cites[2][0]);
    expect(
      await query(
        app,
        sql`select id from answer_citations where product_id = ${world.product.id} and cited_source_id is null`,
      ),
    ).toEqual([]);
    const fetched = browser.fetched.length;
    await close(round.id);
    expect(browser.fetched).toHaveLength(fetched);
  });

  const weeks = async (
    world: World,
    count: number,
    in_headline: boolean,
    after: (week: number) => Promise<void>,
  ) => {
    let last = '';
    for (let week = 1; week <= count; week += 1) {
      const round = await openRound(world, { opens_at: app.clock.now() });
      last = round.id;
      for (const [at, prompt_id] of world.prompt_ids.entries()) {
        for (let n = 0; n < 2; n += 1) {
          const says = { named: at < 2, named_first: at < 1, searched: 'no' };
          await run(world, round.id, { state: 'ok', prompt_id, in_headline, ...says });
        }
      }
      await close(round.id);
      await after(week);
      if (week < count) app.clock.advance(7 * dayMs);
    }
    return last;
  };
  const shares = (world: World) =>
    query(
      app,
      sql<
        Record<string, unknown>
      >`select day::text as day, metric_key, source, value::float as value, dimensions
        from metric_snapshots where product_id = ${world.product.id} order by day, metric_key, dimensions::text`,
    );

  test('after its fourth round of the schedule a pilot is active, and it was in no share until then', async () => {
    const world = await released(app, venues, { prompts: 2, prompt_state: 'pilot' });
    await weeks(world, 4, false, async (week) => {
      const states = await query(
        app,
        sql<{ state: string }>`select state from prompts where product_id = ${world.product.id}`,
      );
      expect(new Set(states.map(({ state }) => state))).toEqual(new Set([week < 4 ? 'pilot' : 'active']));
    });
    expect(await shares(world)).toEqual([]);
  });

  test('writes the shares of the last 28 days, once a day, and none under its floor', async () => {
    const world = await released(app, venues, { prompts: 10 });
    const last = await weeks(world, 4, true, async (week) => {
      // Two answers of a prompt a week: a cell is thin until the third.
      if (week === 2) expect(await shares(world)).toEqual([]);
    });
    const all = await shares(world);
    const today = app.clock.now().toISOString().slice(0, 10);
    const found = all.filter(({ day }) => day === today);
    expect(found).toHaveLength(8);
    expect(found.filter(({ metric_key }) => metric_key === 'answers.named')).toEqual([
      {
        day: today,
        metric_key: 'answers.named',
        source: 'ai_engine',
        value: 0.2,
        dimensions: { country: 'US' },
      },
      {
        day: today,
        metric_key: 'answers.named',
        source: 'ai_engine',
        value: 0.2,
        dimensions: { country: 'US', engine: 'chatgpt' },
      },
    ]);
    expect(found.find(({ metric_key }) => metric_key === 'answers.named_first')).toMatchObject({
      value: 0.1,
    });
    await close(last);
    expect(await shares(world)).toEqual(all);
  });

  test('a share never has answers from both sides of a new model', async () => {
    const world = await released(app, venues, { prompts: 10 });
    const days: string[] = [];
    await weeks(world, 5, true, async (week) => {
      const today = app.clock.now().toISOString().slice(0, 10);
      const today_s = (await shares(world)).filter(({ day }) => day === today);
      // From the fourth round on there is a new model. Two rounds of it are four answers to a prompt, and too few.
      expect(today_s.length > 0, `week ${week}`).toBe(week === 3);
      if (week !== 3) return;
      days.push(today);
      const marked = new Date(app.clock.now().getTime() + 7 * dayMs).toISOString().slice(0, 10);
      await query(
        app,
        sql`insert into annotations (org_id, product_id, kind, subject, starts_on, source, note)
          values (${org_id}, null, 'engine_release', 'chatgpt', ${marked}, 'sample.answer', 'A new model')`,
      );
    });
    await query(app, sql`delete from annotations where kind = 'engine_release'`);
    expect(new Set((await shares(world)).map(({ day }) => day))).toEqual(new Set(days));
  });
});

test.each([
  ['its own', 'chatgpt'],
  ['every', ''],
] as const)('a new model of %s engine begins its share anew', (_words, subject) => {
  const row = (engine: string, day: string) => ({ engine, day }) as AnswerRow;
  const rows = [row('chatgpt', '2027-01-04'), row('chatgpt', '2027-01-11'), row('gemini', '2027-01-04')];
  const kind = 'engine_release';
  const left = afterNewModels(rows, [
    { kind: 'gap', subject: '', starts_on: '2027-01-20' },
    { kind, subject, starts_on: '2027-01-11' },
    { kind, subject, starts_on: '2027-01-05' },
  ]);
  expect(left).toEqual(subject === '' ? [rows[1]] : [rows[1], rows[2]]);
});

describe('sample.read_source', () => {
  const source = (world: World, url: string) =>
    app.build.row('cited_sources', {
      org_id,
      product_id: world.product.id,
      url,
      host: new URL(url).hostname,
    } as never) as Promise<{ id: string }>;
  const read = async (id: string) => {
    await stillSignedIn(app);
    await app.as.member.ok('sample.source_check', { source_id: id });
    await carry(app, worker, 'sample.read_source');
    return (await worker.work()).filter(({ kind }) => kind === 'sample.read_source');
  };

  test('says whether the page names the product, and joins it to its place', async () => {
    const world = await released(app, venues, { name: 'Plancheck' });
    const place = await buildVenue(app.build, {
      network: 'plan-directory',
      directory_kind: 'software',
      url: 'https://directory.example/',
      hosts: ['directory.example'],
    });
    const browser = scriptBrowser(app, () => ({}));
    const url = 'https://www.directory.example/plan-check';
    browser.serve(
      url,
      '<title>Plan check</title><main><p>Plancheck and others that check a plan set.</p></main>',
    );
    const { id } = await source(world, url);
    expect(await read(id)).toMatchObject([{ outcome: 'done' }]);
    expect(await app.find('cited_sources', id)).toMatchObject({
      names_us: 'yes',
      kind: 'review_directory',
      way_in: 'form',
      venue_id: place.id,
      checked_at: app.clock.now(),
    });
  });

  test('a page of which the browser has a part is unknown when that part does not name the product', async () => {
    const world = await released(app, venues, { name: 'Plancheck' });
    const url = `https://long-${app.build.next()}.example/tools`;
    await buildVenue(app.build, {
      network: `long-${app.build.next()}`,
      directory_kind: 'software',
      url: new URL('/', url).href,
      hosts: [new URL(url).hostname],
      browser_rule: JSON.stringify({ reads_per_hour_most: null }),
    });
    const browser = scriptBrowser(app, () => ({ tree: 'document "Tools"\n  Sheetwise', is_cut: true }));
    browser.serve(url, { url, status: 403, content_type: 'text/html', bytes: 1, redirects: 0, text: 'No' });
    const { id } = await source(world, url);
    await read(id);
    await workUntil(app, worker, browser, hourMs);
    expect(browser.opened).toContain(url);
    expect(await app.find('cited_sources', id)).toMatchObject({
      names_us: 'unknown',
      checked_at: expect.any(Date),
    });
  });

  test.each([
    ['does not answer', undefined],
    ['is gone', { status: 404 }],
    ['is refused', refuse.guardrail('allow_list', 'It is not open.')],
  ] as const)('a page that %s is unknown, and never no', async (_words, page) => {
    const world = await released(app, venues, { name: 'Plancheck' });
    const browser = scriptBrowser(app, () => ({}));
    const url = `https://gone-${app.build.next()}.example/page`;
    if (page !== undefined) {
      browser.serve(
        url,
        page instanceof Error
          ? page
          : { url, content_type: 'text/html', bytes: 1, redirects: 0, text: 'No page', ...page },
      );
    }
    const { id } = await source(world, url);
    await read(id);
    expect(await app.find('cited_sources', id)).toMatchObject({
      names_us: 'unknown',
      checked_at: app.clock.now(),
    });
  });

  test('a reading that breaks each time ends as unknown after its last try', async () => {
    const world = await released(app, venues, { name: 'Plancheck' });
    scriptBrowser(app, () => ({}));
    Object.assign(app.fakes.ports.browser, {
      async fetch() {
        throw new Error('The fetcher is broken');
      },
    });
    const { id } = await source(world, 'https://broken.example/page');
    expect(await read(id)).toMatchObject([{ outcome: 'tried_again' }]);
    expect(await app.find('cited_sources', id)).toMatchObject({ checked_at: null });
    for (let turn = 0; turn < 30 && (await worker.queued('sample.read_source')).length > 0; turn += 1) {
      app.clock.advance(hourMs);
      await worker.work();
    }
    expect(await app.find('cited_sources', id)).toMatchObject({
      names_us: 'unknown',
      checked_at: expect.any(Date),
    });
  });
});

test('a page is sorted by its address, its title and the rulebook', () => {
  const community = {
    id: 'sub',
    network: 'reddit',
    community: 'r/architects',
    directory_kind: null,
    url: 'https://www.reddit.com/r/architects',
    hosts: [],
    post_route: 'none',
    reply_route: 'none',
  };
  const world = {
    sites: ['plan.example'],
    others: ['Sheet Wise'],
    places: [
      { ...community, id: 'all', community: null, url: 'https://www.reddit.com/', reply_route: 'by_hand' },
      community,
    ],
  };
  const sorted = (url: string, title = '') => Object.values(sortSource({ url, title }, world));
  expect(sorted('https://docs.plan.example/x')).toEqual(['own_page', 'ours', null]);
  expect(sorted('https://old.reddit.com/r/other/comments/1')).toEqual(['community_thread', 'thread', 'all']);
  expect(sorted('https://www.reddit.com/r/architects/comments/1')).toEqual([
    'community_thread',
    'none',
    'sub',
  ]);
  expect(sorted('https://www.youtube.com/watch?v=1', 'The best checkers')).toEqual(['video', 'none', null]);
  expect(sorted('https://apps.apple.com/us/app/x/id1')).toEqual(['store_page', 'none', null]);
  expect(sorted('https://www.g2.com/categories/x')).toEqual(['review_directory', 'form', null]);
  expect(sorted('https://github.com/someone/awesome-plans')).toEqual(['list_article', 'pull_request', null]);
  expect(sorted('https://www.sheetwise.com/features')).toEqual(['other_product', 'none', null]);
  expect(sorted('https://docs.sheetwise.com/start')).toEqual(['documentation', 'none', null]);
  expect(sorted('https://blog.example/sheetwise-vs-draftline')).toEqual([
    'comparison_article',
    'author',
    null,
  ]);
  expect(sorted('https://blog.example/p/1', '7 best plan checkers')).toEqual([
    'list_article',
    'author',
    null,
  ]);
  expect(sorted('https://paper.example/news/plans')).toEqual(['news', 'none', null]);
  expect(sorted('https://blog.example/p/2', 'How we work')).toEqual(['other', 'none', null]);
});
