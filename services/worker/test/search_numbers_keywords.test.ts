/** Bing's numbers, and the paid volumes of queries. Chapter 09 section 4, chapter 15 section 4.2. */
import { json } from '@superseo/db';
import { buildProductSource } from '@superseo/testing/builders/product';
import {
  buildAudit,
  buildAuditFinding,
  buildEarnedLink,
  buildSearchQuery,
  buildSitePage,
} from '@superseo/testing/builders/search_answers';
import { sql } from 'kysely';
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest';
import { type Answers, type Asked, createWorld, hour, org_id, type World } from './search_numbers/world.ts';

let world: World;
beforeAll(async () => {
  world = await createWorld();
}, 60_000);
beforeEach(() => world.reset());
afterAll(() => world?.close());

const site = 'https://shop.example/';
const guide = 'https://shop.example/guide';
const bingKey = { api_key: 'made-up-bing-key-9f3c2b7a41d8' };
const at = (day: string) => `/Date(${Date.parse(`${day}T08:00:00Z`)}-0800)/`;
const methodOf = ({ url }: Asked) => url.pathname.split('/').at(-1) ?? '';
const queriesOf = (product_id: string) =>
  world.inOrg(
    sql<{ text: string; origin: string }>`select text, origin from search_queries
      where product_id = ${product_id} order by text`,
  );

describe('collect.bing_webmaster', () => {
  const kind = 'collect.bing_webmaster';
  const day = (date: string, Clicks: number, Impressions: number) => ({
    Date: at(date),
    Clicks,
    Impressions,
  });
  const week = (Query: string, date: string, Clicks: number, Impressions: number, place: number) => ({
    ...day(date, Clicks, Impressions),
    Query,
    AvgImpressionPosition: place,
    AvgClickPosition: -1,
  });
  const crawl = {
    Date: at('2027-01-09'),
    CrawledPages: 100,
    CrawlErrors: 3,
    InIndex: 39,
    InLinks: 210,
    Code2xx: 96,
    Code301: 1,
    Code302: 0,
    Code4xx: 3,
    Code5xx: 0,
    AllOtherCodes: 0,
    BlockedByRobotsTxt: 2,
    ContainsMalware: 0,
  };
  const given: Record<string, unknown> = {
    GetRankAndTrafficStats: [day('2027-01-05', 3, 40), day('2027-01-11', 1, 12)],
    GetQueryStats: [week('crop image', '2027-01-02', 5, 90, 7), week('png', '2027-01-09', 2, 30, 4)],
    GetPageStats: [week(guide, '2027-01-09', 2, 35, 5)],
    GetPageQueryStats: [week('png', '2027-01-09', 2, 30, 4)],
    GetCrawlStats: [crawl],
    GetCrawlIssues: [{ Url: guide, HttpCode: 404, Issues: 4, InLinks: 1 }],
    GetLinkCounts: { Links: [{ Url: guide, Count: 2 }], TotalPages: 1 },
    GetUrlLinks: {
      Details: [
        { Url: 'https://blog.example/tools', AnchorText: 'a tool' },
        { Url: 'https://www.shop.example/other', AnchorText: 'ours' },
      ],
      TotalPages: 1,
    },
  };
  const bing =
    (answers: Record<string, unknown> = given): Answers =>
    (asked) => {
      const answer = answers[methodOf(asked)];
      return answer === undefined ? undefined : { json: { d: answer } };
    };
  const slowed = {
    status: 400,
    json: { ErrorCode: 5, Message: 'ThrottleHost' },
    headers: { date: 'Tue, 12 Jan 2027 09:00:00 GMT' },
  };
  const source = (more: object = {}) =>
    world.source({
      source: 'bing_webmaster',
      provider: 'bing_webmaster',
      credential: bingKey,
      target: site,
      ...more,
    });

  test('the days make the numbers, and the weeks stand beside them', async () => {
    const { app } = world;
    const { id, product_id } = await source();
    world.answer(bing());
    const run = await app.as.admin.ok('metric.collect', { metric_source_id: id });
    expect(await world.collect(kind, id)).toMatchObject([{ outcome: 'done' }]);
    expect(await world.runs(id)).toMatchObject([{ id: run.id, state: 'ok', covered_to: '2027-01-11' }]);
    const about = { source: 'bing_webmaster', time_zone: 'America/Los_Angeles', dimensions: {} };
    expect(await world.values(product_id, 'bing.clicks')).toMatchObject([
      { day: '2027-01-05', value: '3', provisional: false, ...about },
      { day: '2027-01-11', value: '1', provisional: true },
    ]);
    expect(await world.values(product_id, 'bing.impressions')).toMatchObject([
      { value: '40' },
      { value: '12' },
    ]);
    expect(
      await world.inOrg(sql`select date::text, query, page, clicks::integer, position::float, data_state
        from search_rows where product_id = ${product_id} and source = 'bing'
        order by date, num_nonnulls(query, page), query`),
    ).toEqual([
      { date: '2027-01-02', query: 'crop image', page: null, clicks: 5, position: 7, data_state: 'final' },
      { date: '2027-01-05', query: null, page: null, clicks: 3, position: null, data_state: 'final' },
      { date: '2027-01-09', query: 'png', page: null, clicks: 2, position: 4, data_state: 'final' },
      { date: '2027-01-09', query: null, page: guide, clicks: 2, position: 5, data_state: 'final' },
      { date: '2027-01-09', query: 'png', page: guide, clicks: 2, position: 4, data_state: 'final' },
      { date: '2027-01-11', query: null, page: null, clicks: 1, position: null, data_state: 'fresh' },
    ]);
    expect(await queriesOf(product_id)).toEqual([
      { text: 'crop image', origin: 'bing' },
      { text: 'png', origin: 'bing' },
    ]);
    expect((await app.find('metric_sources', id))?.settings).toMatchObject({
      crawl: {
        newest: { date: '2027-01-09', in_index: 39, crawl_errors: 3 },
        issues: 1,
        issue_items: [{ url: guide, http_status: 404, issues: ['error_4xx'], in_links: 1 }],
      },
    });
    // Only the total of the days is a number of Bing's. The clicks of the weeks are not added to it.
    const { items } = await app.as.viewer.ok('metric.query', { product_id, metrics: ['bing.clicks'] });
    expect(items).toMatchObject([{ value: 4 }]);
  });

  test('persists a bounded top-100 crawl issue summary sorted by in_links desc and preserves full count', async () => {
    const { app } = world;
    const { id } = await source();
    const many = Array.from({ length: 120 }, (_, index) => ({
      Url: `https://shop.example/page-${String(index).padStart(3, '0')}#section`,
      HttpCode: index % 2 === 0 ? 404 : 500,
      Issues: index % 2 === 0 ? 4 : 8,
      InLinks: index,
    }));
    many.push({
      Url: 'https://user:secret@shop.example/secret-url?token=secret&api_key=abc#frag',
      HttpCode: 404,
      Issues: 4,
      InLinks: 999,
    });
    world.answer(bing({ ...given, GetCrawlIssues: many }));
    expect(await world.collect(kind, id)).toMatchObject([{ outcome: 'done' }]);
    const settings = (await app.find('metric_sources', id))?.settings as {
      crawl: {
        issues: number;
        issue_items: { url: string; http_status: number; issues: string[]; in_links: number }[];
      };
    };
    expect(settings.crawl.issues).toBe(121);
    expect(settings.crawl.issue_items).toHaveLength(100);
    expect(settings.crawl.issue_items[0]).toEqual({
      url: 'https://shop.example/secret-url',
      http_status: 404,
      issues: ['error_4xx'],
      in_links: 999,
    });
    expect(JSON.stringify(settings.crawl.issue_items)).not.toMatch(/token=|api_key=|#frag/);
    expect(settings.crawl.issue_items[1]).toEqual({
      url: 'https://shop.example/page-119',
      http_status: 500,
      issues: ['error_5xx'],
      in_links: 119,
    });
    expect(settings.crawl.issue_items.at(-1)?.in_links).toBe(21);
  });

  test('a link of another site is kept once, with the task that earned it, and is seen again', async () => {
    const { app } = world;
    const { id, product_id } = await source();
    const first = new Date('2027-01-01T00:00:00Z');
    const known = await buildEarnedLink(app.build, {
      org_id,
      product_id,
      from_url: 'https://blog.example/tools',
      to_url: guide,
      linked: true,
      found_by: 'a person',
      first_seen: first,
      last_seen: first,
    });
    for (const _ of ['once', 'again']) {
      world.answer(bing());
      await world.collect(kind, id);
    }
    expect(await world.count('earned_links', product_id)).toBe(1);
    expect(await app.find('earned_links', known.id)).toMatchObject({
      found_by: 'a person',
      first_seen: first,
      last_seen: app.clock.now(),
    });
  });

  test('a second run writes nothing, and a corrected day takes the place of the old one', async () => {
    const { id, product_id } = await source();
    world.answer(bing());
    await world.collect(kind, id);
    const counts = () =>
      Promise.all([world.count('metric_snapshots', product_id), world.count('search_rows', product_id)]);
    const before = await counts();
    world.answer(bing());
    await world.collect(kind, id);
    expect(await counts()).toEqual(before);
    world.answer(bing({ ...given, GetRankAndTrafficStats: [day('2027-01-11', 6, 15)] }));
    await world.collect(kind, id);
    expect(await world.values(product_id, 'bing.clicks')).toMatchObject([{ value: '3' }, { value: '6' }]);
  });

  test('when Bing wants to be left alone the numbers are kept, and before them the run waits', async () => {
    const { id, product_id } = await source();
    const whole = bing();
    world.answer((asked) => (methodOf(asked) === 'GetPageQueryStats' ? slowed : whole(asked)));
    expect(await world.drive(world.collect(kind, id))).toMatchObject([{ outcome: 'done' }]);
    expect(await world.values(product_id, 'bing.clicks')).toHaveLength(2);

    await world.reset();
    world.answer(() => slowed);
    const other = await source();
    expect(await world.drive(world.collect(kind, other.id))).toMatchObject([{ outcome: 'waits' }]);
    expect(await world.runs(other.id)).toMatchObject([{ state: 'queued', error: null }]);
  });

  const refused = { status: 400, json: { ErrorCode: 8, Message: 'InvalidParameter' } };
  const linkedOf = ({ url }: Asked) => JSON.parse(url.searchParams.get('link') ?? '""') as string;

  test('one page that Bing refuses costs neither the numbers nor what the others have', async () => {
    const { id, product_id } = await source();
    const tool = `${site}tool`;
    const whole = bing({
      ...given,
      GetPageStats: [week(guide, '2027-01-09', 9, 35, 5), week(tool, '2027-01-09', 2, 20, 5)],
      GetLinkCounts: {
        Links: [
          { Url: guide, Count: 9 },
          { Url: tool, Count: 2 },
        ],
        TotalPages: 1,
      },
    });
    world.answer((asked) => {
      const isGuide = asked.url.search.includes(encodeURIComponent('/guide'));
      if (isGuide && methodOf(asked) === 'GetPageQueryStats') return refused;
      if (isGuide && methodOf(asked) === 'GetUrlLinks') return { json: { d: { Details: 'none' } } };
      return whole(asked);
    });
    expect(await world.drive(world.collect(kind, id))).toMatchObject([{ outcome: 'done' }]);
    expect(await world.values(product_id, 'bing.clicks')).toHaveLength(2);
    expect(
      await world.inOrg(sql`select page from search_rows where product_id = ${product_id}
        and query is not null and page is not null`),
    ).toEqual([{ page: tool }]);
    expect(world.asked.filter((one) => methodOf(one) === 'GetUrlLinks').map(linkedOf)).toEqual([guide, tool]);
    expect(await world.count('earned_links', product_id)).toBe(1);
  });

  test('when Bing is down behind the totals, they are kept', async () => {
    const { id, product_id } = await source();
    const whole = bing();
    world.answer((asked) =>
      methodOf(asked) === 'GetUrlLinks' ? { status: 503, json: { Message: 'down' } } : whole(asked),
    );
    expect(await world.drive(world.collect(kind, id))).toMatchObject([{ outcome: 'done' }]);
    expect(await world.values(product_id, 'bing.clicks')).toHaveLength(2);
  });

  test('a link from a site of the product is not earned, and a neighbour on a shared host is one', async () => {
    const { app } = world;
    const { id, product_id } = await source();
    const add = (kind: string, url: string) =>
      buildProductSource(app.build, { org_id, product_id, kind: kind as never, url });
    await add('site', 'https://acme.github.io/');
    await add('documents', 'https://github.com/acme/app');
    const from = [
      'https://docs.shop.example/a',
      'https://shop.example/b',
      'https://acme.github.io/c',
      'https://github.com/acme/other',
      'https://github.com/someone/list',
      'https://someone.github.io/d',
      'https://blog.example/e',
    ];
    const Details = from.map((Url) => ({ Url, AnchorText: null }));
    world.answer(bing({ ...given, GetUrlLinks: { Details, TotalPages: 1 } }));
    await world.collect(kind, id);
    expect(
      await world.inOrg(sql`select from_url from earned_links where product_id = ${product_id} order by 1`),
    ).toEqual([
      { from_url: 'https://blog.example/e' },
      { from_url: 'https://github.com/someone/list' },
      { from_url: 'https://someone.github.io/d' },
    ]);
  });

  test('new and changed pages and those with a finding are looked up in Bing’s index', async () => {
    const { app } = world;
    const { id, product_id } = await source();
    const old = new Date('2026-10-01T00:00:00Z');
    const page = (words: string, values: object = {}) =>
      buildSitePage(app.build, { org_id, product_id, url: `${site}${words}`, created_at: old, ...values });
    await page('has');
    await page('bad');
    const found = await page('finding');
    await page('lacks', { created_at: new Date('2027-01-05T00:00:00Z') });
    await page('gone', { state: 'retired' });
    await buildSitePage(app.build, { org_id, product_id, url: 'https://elsewhere.example/x' });
    const info = (HttpStatus: number, crawled: string) => ({
      Url: guide,
      IsPage: true,
      HttpStatus,
      DocumentSize: 10,
      AnchorCount: 1,
      DiscoveryDate: crawled,
      LastCrawledDate: crawled,
      TotalChildUrlCount: 0,
    });
    const whole = bing();
    const outside: Answers = (asked) => {
      if (methodOf(asked) !== 'GetUrlInfo') return whole(asked);
      const { search } = asked.url;
      if (search.includes('bad')) return refused;
      return { json: { d: search.includes('lacks') ? null : info(200, at('2027-01-09')) } };
    };
    const looked = () =>
      world.asked
        .filter((asked) => methodOf(asked) === 'GetUrlInfo')
        .map(({ url }) => (JSON.parse(url.searchParams.get('url') ?? '""') as string).slice(site.length));
    world.answer(outside);
    expect(await world.drive(world.collect(kind, id))).toMatchObject([{ outcome: 'done' }]);
    expect(looked()[0]).toBe('lacks');
    expect(looked().sort()).toEqual(['bad', 'finding', 'has', 'lacks']);
    const settings = (await app.find('metric_sources', id))?.settings as { index: { url: string }[] };
    const stateOf = (words: string) => settings.index.find(({ url }) => url === `${site}${words}`);
    expect(stateOf('has')).toMatchObject({ has_page: true, http_status: 200 });
    expect(stateOf('lacks')).toMatchObject({ has_page: false, http_status: null });
    expect(stateOf('bad')).toMatchObject({ has_page: null });

    world.answer(outside);
    await world.collect(kind, id);
    expect(looked()).toEqual([]);

    app.clock.set('2027-01-13T09:00:00Z');
    const audit = await buildAudit(app.build, { org_id, product_id });
    await buildAuditFinding(app.build, { org_id, product_id, audit_id: audit.id, page_id: found.id });
    await world.inOrg(sql`update site_pages set content_changed_at = '2027-01-13T01:00:00Z'
      where product_id = ${product_id} and url like '%/has'`);
    world.answer(outside);
    await world.collect(kind, id);
    expect(looked()).toEqual(['has', 'lacks', 'finding']);
  });

  test('another site is read from its beginning, and the former one is told from it', async () => {
    const { app } = world;
    const { id, product_id } = await source();
    world.answer(bing());
    await world.collect(kind, id);
    app.clock.set('2027-01-12T10:00:00Z');
    const other = 'https://other.example/';
    await world.inOrg(sql`update connections set selected_resources = array[${other}]
      where id = (select connection_id from metric_sources where id = ${id})`);
    await world.inOrg(sql`update metric_sources set target = ${other} where id = ${id}`);
    const none = { GetQueryStats: [], GetPageStats: [], GetCrawlStats: [], GetCrawlIssues: [] };
    const next = { ...none, GetLinkCounts: { Links: [], TotalPages: 0 } };
    world.answer(
      bing({ ...next, GetRankAndTrafficStats: [day('2026-12-01', 50, 60), day('2027-01-05', 70, 80)] }),
    );
    expect(await world.collect(kind, id)).toMatchObject([{ outcome: 'done' }]);
    expect(await world.values(product_id, 'bing.clicks')).toMatchObject([
      { day: '2026-12-01', value: '50' },
      { day: '2027-01-05', value: '70' },
      { day: '2027-01-11', value: null, withheld: true },
    ]);
    expect(await world.count('search_rows', product_id)).toBe(2);
    expect((await app.find('metric_sources', id))?.settings).toMatchObject({
      crawl: { newest: null, issues: 0 },
    });
    expect(
      await world.inOrg(
        sql`select subject, starts_on::text from annotations where product_id = ${product_id}`,
      ),
    ).toEqual([{ subject: 'bing_webmaster', starts_on: '2026-12-01' }]);
  });

  test('a wrong key is no answer, and nothing is counted as zero', async () => {
    const { app } = world;
    const { id, product_id, connection_id } = await source();
    world.answer(() => ({ status: 400, json: { ErrorCode: 3, Message: 'InvalidApiKey' } }));
    expect(await world.drive(world.collect(kind, id))).toMatchObject([{ outcome: 'failed' }]);
    expect(await world.runs(id)).toMatchObject([
      { state: 'failed', error: expect.stringContaining('API key') },
    ]);
    expect(await world.count('metric_snapshots', product_id)).toBe(0);
    expect(await app.find('metric_sources', id)).toMatchObject({ state: 'late' });
    // Once is a doubt. The check of the connection comes 5 minutes later, and says that it is lost.
    expect(await app.find('connections', connection_id)).toMatchObject({
      first_refused_at: app.clock.now(),
      last_error: expect.stringContaining('API key'),
    });
  });
});

describe('collect.keyword_data', () => {
  const kind = 'collect.keyword_data';
  const task_id = '01121100-1535-0110-0000-0dd4cc9dba55';
  const answered = (result: unknown, [code, message]: [number, string] = [20000, 'Ok.'], cost = 0) => ({
    json: {
      version: '0.1',
      status_code: 20000,
      status_message: 'Ok.',
      cost,
      tasks_count: 1,
      tasks_error: 0,
      tasks: [{ id: task_id, status_code: code, status_message: message, cost, result }],
    },
  });
  const place = {
    location_code: 2840,
    location_name: 'United States',
    location_code_parent: null,
    country_iso_code: 'US',
  };
  const volume = (keyword: string, search_volume: number | null) => ({
    keyword,
    spell: null,
    search_volume,
    competition_index: 7,
    monthly_searches: null,
  });
  const created = () => answered(null, [20100, 'Task Created.'], 0.06);
  const answersBy =
    (answers: Record<string, Answers>): Answers =>
    (asked) =>
      Object.entries(answers).find(([path]) => asked.url.pathname.includes(path))?.[1](asked);
  /** What the check of the connection reads, which comes after a trouble. */
  const account = () => answered([{ login: 'keywords-account', money: { balance: 12.5 } }]);
  const posts = () => world.asked.filter(({ url }) => url.pathname.endsWith('/task_post'));

  async function paid(more: { provider?: 'keyword_data' | 'bing_webmaster'; budget?: number } = {}) {
    const { app } = world;
    const { provider = 'keyword_data', budget = 5_000_000 } = more;
    const credential =
      provider === 'keyword_data'
        ? { login: 'keywords-account', password: 'made-up-password-51c7' }
        : bingKey;
    // The connection alone: the source is made by the request.
    const made = await world.source({ source: 'reddit_ads_unused', provider, credential, target: site });
    await world.inOrg(sql`delete from metric_sources where id = ${made.id}`);
    if (provider === 'keyword_data' && budget > 0) {
      await app.as.owner.ok('budget.set', {
        subject: 'connection',
        subject_id: made.connection_id,
        period: 'month',
        amount_micros: budget,
      } as never);
    }
    return made;
  }
  async function ask(made: { product_id: string; connection_id: string }, more: object = {}) {
    const { app } = world;
    const { run } = await app.as.owner.ok('metric.collect_paid', {
      product_id: made.product_id,
      connection_id: made.connection_id,
      kind: 'volumes',
      queries: ['Crop Image', 'png tools'],
      country: 'us',
      language: 'en-US',
      ...more,
    } as never);
    expect(app.fakes.jobs.of(kind).at(-1)).toMatchObject({
      payload: { metric_source_id: run.metric_source_id, org_id },
      key: `${kind}:${run.metric_source_id}`,
    });
    return { id: run.metric_source_id, run_id: run.id };
  }

  test('a task is started once, waited for and read, and the run says what it cost', async () => {
    const { app } = world;
    const made = await paid();
    await buildSearchQuery(app.build, {
      org_id,
      product_id: made.product_id,
      text: 'png tools',
      origin: 'person',
    });
    const { id, run_id } = await ask(made);
    let isReady = false;
    const outside = answersBy({
      '/locations/us': () => answered([place]),
      '/task_post': created,
      '/task_get/': () =>
        isReady
          ? answered([volume('crop image', 260), volume('png tools', null)])
          : answered(null, [40602, 'Task In Queue.']),
    });
    world.answer(outside);
    expect(await world.collect(kind, id)).toMatchObject([{ outcome: 'waits' }]);
    expect(posts()).toHaveLength(1);
    expect(posts()[0]?.body).toMatchObject({
      keywords: ['crop image', 'png tools'],
      location_code: 2840,
      language_code: 'en',
      tag: expect.any(String),
    });
    expect(await world.runs(id)).toMatchObject([{ id: run_id, state: 'queued' }]);

    app.clock.set(new Date(app.clock.now().getTime() + hour));
    expect(await world.work(kind)).toMatchObject([{ outcome: 'waits' }]);
    isReady = true;
    app.clock.set(new Date(app.clock.now().getTime() + hour));
    expect(await world.work(kind)).toMatchObject([{ outcome: 'done' }]);
    expect(posts()).toHaveLength(1);
    expect(await world.runs(id)).toMatchObject([
      { id: run_id, state: 'ok', cost_micros: 60_000, raw_file_key: expect.any(String) },
    ]);
    // What a person asked for by hand keeps its origin.
    expect(await queriesOf(made.product_id)).toEqual([
      { text: 'crop image', origin: 'keyword_data' },
      { text: 'png tools', origin: 'person' },
    ]);
    // It has no schedule: each run is a yes of its own.
    expect(await app.find('metric_sources', id)).toMatchObject({
      next_run_at: null,
      is_paid: true,
      state: 'ok',
    });

    // The next request is another task, and its cost is of its own run.
    await ask(made, { queries: ['svg'] });
    world.answer(outside);
    await world.collect(kind, id);
    expect(posts()).toHaveLength(1);
    expect(posts()[0]?.body).toMatchObject({ keywords: ['svg'] });
  });

  test('a start whose answer was lost is looked for, and not paid again', async () => {
    const { app } = world;
    const { id } = await ask(await paid());
    let reference = '';
    world.answer(
      answersBy({
        '/locations/us': () => answered([place]),
        '/task_post': ({ body }) => {
          reference = String(body.tag);
          return { status: 500, json: { status_code: 50000, status_message: 'Internal Error.' } };
        },
      }),
    );
    const [end] = await world.drive(world.collect(kind, id));
    expect(end?.outcome).toMatch(/tried_again|waits/);
    expect(posts()).toHaveLength(1);

    world.answer(
      answersBy({
        '/user_data': account,
        '/id_list': () =>
          answered([{ id: task_id, cost: 0.06, metadata: { function: 'search_volume', tag: reference } }]),
        '/task_get/': () => answered([volume('crop image', 260)]),
      }),
    );
    await world.inOrg(
      sql`update connections set state = 'healthy', state_reason = null where org_id = ${org_id}`,
    );
    for (const _ of ['found', 'read']) {
      app.clock.set(new Date(app.clock.now().getTime() + hour));
      await world.drive(world.work(kind));
    }
    expect(posts()).toEqual([]);
    expect((await world.runs(id)).at(-1)).toMatchObject({ state: 'ok', cost_micros: 60_000 });
  });

  test('a task that failed, a country without numbers and a budget that nobody set end the run', async () => {
    const { app } = world;
    const failed = await ask(await paid());
    world.answer(
      answersBy({
        '/locations/us': () => answered([place]),
        '/task_post': created,
        '/task_get/': () => answered(null, [40103, 'Task execution failed.']),
      }),
    );
    await world.collect(kind, failed.id);
    app.clock.set(new Date(app.clock.now().getTime() + hour));
    expect(await world.work(kind)).toMatchObject([{ outcome: 'failed' }]);
    expect(await world.runs(failed.id)).toMatchObject([
      { state: 'failed', error: expect.stringContaining('Task execution failed'), cost_micros: 60_000 },
    ]);
    expect(posts()).toHaveLength(1);

    await world.reset();
    const nowhere = await ask(await paid(), { country: 'aq' });
    world.answer(answersBy({ '/locations/aq': () => answered([]) }));
    expect(await world.collect(kind, nowhere.id)).toMatchObject([{ outcome: 'failed' }]);
    expect(await world.runs(nowhere.id)).toMatchObject([
      { state: 'failed', error: expect.stringContaining('aq'), cost_micros: 0 },
    ]);

    // The budget was taken away after the yes.
    await world.reset();
    const made = await paid();
    const { id } = await ask(made);
    await world.inOrg(sql`delete from budgets where connection_id = ${made.connection_id}`);
    world.answer(answersBy({ '/locations/us': () => answered([place]), '/task_post': created }));
    expect(await world.collect(kind, id)).toMatchObject([{ outcome: 'failed' }]);
    expect(posts()).toEqual([]);
    expect(await world.runs(id)).toMatchObject([{ state: 'failed', cost_micros: 0 }]);
  });

  test('without a yes nothing is paid', async () => {
    const { id } = await ask(await paid());
    await world.inOrg(sql`update metric_sources set paid_confirmed_at = null where id = ${id}`);
    world.answer(() => undefined);
    await world.collect(kind, id);
    expect(world.asked).toEqual([]);
    expect(await world.runs(id)).toMatchObject([{ state: 'failed', error: 'Its cost was not confirmed' }]);
  });

  test('Bing answers at once and for nothing, volumes and terms that are near', async () => {
    const made = await paid({ provider: 'bing_webmaster' });
    const { id } = await ask(made);
    const weeks = [1, 2, 3, 4, 5].map((n) => ({
      Date: at(`2026-12-0${n}`),
      Impressions: 10,
      BroadImpressions: 40,
    }));
    world.answer((asked) =>
      methodOf(asked) === 'GetKeywordStats'
        ? { json: { d: weeks } }
        : { json: { d: [{ Query: 'Crop A Photo', Impressions: 9, BroadImpressions: 12 }] } },
    );
    expect(await world.collect(kind, id)).toMatchObject([{ outcome: 'done' }]);
    expect(Object.fromEntries(world.asked[0]?.url.searchParams ?? [])).toMatchObject({
      q: 'crop image',
      country: 'us',
      language: 'en-US',
    });
    expect(await world.runs(id)).toMatchObject([{ state: 'ok', cost_micros: 0 }]);
    await ask(made, { kind: 'related', queries: ['crop image'], country: undefined, language: undefined });
    expect(await world.collect(kind, id)).toMatchObject([{ outcome: 'done' }]);
    expect((await queriesOf(made.product_id)).map(({ text }) => text)).toEqual([
      'crop a photo',
      'crop image',
      'png tools',
    ]);
  });

  test('a source that does not say what to ask fails, and says so', async () => {
    const made = await paid();
    const { id } = await ask(made);
    await world.inOrg(sql`update metric_sources set settings = ${json({})} where id = ${id}`);
    world.answer(() => undefined);
    await world.collect(kind, id);
    expect(await world.runs(id)).toMatchObject([
      { state: 'failed', error: 'The source does not say which queries to ask for' },
    ]);
  });
});
