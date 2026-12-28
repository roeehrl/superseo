/** `collect.site_crawl`: chapter 09 sections 3, 4 and 5.5, chapter 21 section 25. */
import { refuse } from '@superseo/api-contract/ops';
import { orgFileKey } from '@superseo/api-contract/ports';
import { buildRun } from '@superseo/testing/builders/knowledge_agents';
import { buildTask } from '@superseo/testing/builders/plans';
import { buildFact } from '@superseo/testing/builders/product';
import { buildAudit, buildAuditFinding, buildSitePage } from '@superseo/testing/builders/search_answers';
import { sql } from 'kysely';
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest';
import job from '../src/jobs/collect.site_crawl.ts';
import { readCrawl } from '../src/site_jobs/index.ts';
import { createTestWorker, webPage } from '../src/testing.ts';
import { html, sitemap, words } from './site/pages.ts';
import { createWorld, day, minute, org_id, type World } from './site/world.ts';

const kind = 'collect.site_crawl';
/** The job, with something else in what it opens a browser with. */
const opensWith = (more: object): typeof job => ({
  ...job,
  run: (ctx, payload) => {
    const asSystem: typeof ctx.routes.asSystem = (by, operation, input, options) =>
      ctx.routes.asSystem(
        by,
        operation,
        operation === 'browser.session_open' ? { ...input, ...more } : input,
        options,
      );
    return job.run({ ...ctx, routes: { ...ctx.routes, asSystem } }, payload);
  },
});
let world: World;
beforeAll(async () => {
  // A session that names nothing is refused, so these crawls wait for no browser. The one that does has its own worker.
  world = await createWorld({ jobs: [opensWith({ product_id: null })] });
}, 60_000);
beforeEach(() => world.reset());
afterAll(() => world?.close(), 60_000);

type Site = Awaited<ReturnType<World['site']>>;
const payloadOf = ({ product_id, source_id }: Site) => ({ org_id, product_id, source_id });
const crawl = (site: Site) => world.run(kind, payloadOf(site));
/** Runs what is due until nothing waits, moving the clock to the next time. */
async function toTheEnd(site: Site) {
  let ends = await crawl(site);
  const all = [...ends];
  for (let round = 0; ends.at(-1)?.outcome === 'waits' && round < 40; round += 1) {
    const next = ends.at(-1)?.next ?? world.app.clock.now();
    await world.app.clock.advance(Math.max(0, next.getTime() - world.app.clock.now().getTime()));
    ends = await world.work(kind);
    all.push(...ends);
  }
  return all;
}
const later = (ms: number) => world.app.clock.advance(ms);
const rowsOf = async (site: Site) => {
  const rows = await world.inOrg(sql<Record<string, unknown>>`
    select id, url, state, state_reason, kind, title, language, canonical_url, content_hash, content_changed_at,
      lastmod_declared, last_fetched_at, source_id, left_alone from site_pages
    where product_id = ${site.product_id} order by url`);
  return new Map(rows.map((row) => [String(row.url).replace(site.origin, ''), row]));
};
const source = (site: Site) => world.app.find('product_sources', site.source_id);
const read = (site: Site) => readCrawl(world.app.main.api.ports.files, org_id, site.source_id);
const fetchedSince = (from: number, site: Site) =>
  world.browser.fetched.slice(from).map((url) => url.replace(site.origin, ''));

const self = (site: Site, path: string) => ({
  head: `<link rel="canonical" href="${site.at(path)}">`,
});

/** A home page, a price page that no sitemap names, and two guides that only the sitemap names. */
async function smallSite() {
  const site = await world.site();
  site.serve('/robots.txt', 'User-agent: *\nDisallow: /private\n');
  site.serve(
    '/sitemap.xml',
    sitemap([site.at('/')], [site.at('/guides/one'), '2027-01-02'], [site.at('/guides/two')]),
    { content_type: 'application/xml' },
  );
  site.serve(
    '/',
    html('Pad', `${words('Home')}<a href="/private/x">x</a><a href="/file.pdf">pdf</a>`, self(site, '/')),
  );
  site.serve('/pricing', html('Prices', words('Price')));
  site.serve('/guides/one', html('One', words('First'), self(site, '/guides/one')));
  site.serve('/guides/two', html('Two', words('Second'), self(site, '/guides/two')));
  return site;
}

describe('the first crawl', () => {
  test('finds the pages by the sitemap, the home page and the links, and keeps what each one says', async () => {
    const site = await smallSite();
    const from = world.browser.fetched.length;
    expect(await toTheEnd(site)).toMatchObject([{ outcome: 'done' }]);
    const rows = await rowsOf(site);
    expect([...rows.keys()]).toEqual(['/', '/guides/one', '/guides/two', '/pricing']);
    expect(rows.get('/guides/one')).toMatchObject({
      state: 'new',
      kind: 'guide',
      title: 'One',
      language: 'en',
      source_id: site.source_id,
      lastmod_declared: new Date('2027-01-02T00:00:00Z'),
      // Nobody knows how old a page of the first inventory is.
      content_changed_at: null,
      last_fetched_at: world.app.clock.now(),
    });
    // What robots.txt closes is not asked for, and a file is no page.
    const fetched = fetchedSince(from, site);
    expect(fetched).not.toContain('/private/x');
    expect(fetched).not.toContain('/file.pdf');
    expect(new Set(fetched).size).toBe(fetched.length);
    expect(fetched[0]).toBe('/robots.txt');

    const kept = await read(site);
    expect(kept).toMatchObject({ is_cut: false, sitemaps: [{ pages: 3, error: null }] });
    expect(kept?.pages.get(site.at('/private/x'))).toMatchObject({ fault: 'robots', status: null });
    expect(kept?.pages.get(site.at('/'))).toMatchObject({ status: 200, in_sitemap: true });
    expect(kept?.pages.get(site.at('/pricing'))).toMatchObject({
      in_sitemap: false,
      markup: { title: 'Prices', headings: ['Prices'], canonicals: [] },
    });
    expect(await source(site)).toMatchObject({ read_state: 'read', read_count: 4, learned: { pages: 4 } });

    // The same night again finds its work done.
    const before = world.browser.fetched.length;
    expect(await crawl(site)).toMatchObject([{ outcome: 'done' }]);
    expect(world.browser.fetched.length).toBe(before);
    expect(await rowsOf(site)).toEqual(rows);
  });

  test('a rendered page of each template stands beside its first HTML, or the reason why there is none', async () => {
    const site = await smallSite();
    await toTheEnd(site);
    const kept = await read(site);
    expect(kept?.rendered.map(({ template }) => template)).toEqual([
      'home /',
      'guide /guides/*',
      'product /*',
    ]);
    for (const one of kept?.rendered ?? []) {
      expect(one).toMatchObject({ characters: null, error: expect.any(String) });
      expect(one.error).not.toBe('');
    }
  });

  test('a page that a browser opens is kept with its text and its picture', async () => {
    const site = await smallSite();
    // A task with no place of its own is about the product's sites, and its session may open those and nothing else.
    const { id: task_id } = await buildTask(world.app.build, { org_id, product_id: site.product_id });
    const worker = await createTestWorker(world.app, { jobs: [opensWith({ task_id })] });
    try {
      world.browser.answer(() => ({ title: 'As drawn', tree: 'document "As drawn"\n  heading "Pad"' }));
      const from = world.browser.opened.length;
      await worker.add(kind, payloadOf(site));
      const ends = await world.browser.workThrough(worker);
      expect(ends.filter((end) => end.kind === kind).at(-1)).toMatchObject({ outcome: 'done' });
      expect(world.browser.opened.slice(from).sort()).toEqual([
        site.at('/'),
        site.at('/guides/one'),
        site.at('/pricing'),
      ]);
      const kept = await read(site);
      expect(kept?.rendered).toHaveLength(3);
      for (const one of kept?.rendered ?? []) {
        expect(one).toMatchObject({ error: null, text: expect.stringContaining('heading "Pad"') });
        expect(await world.app.main.api.ports.files.get(one.screenshot_key ?? '')).not.toBeNull();
      }
      // The next whole crawl draws them anew, and leaves no picture of this one.
      await later(7 * day);
      await toTheEnd(site);
      for (const one of kept?.rendered ?? []) {
        expect(await world.app.main.api.ports.files.get(one.screenshot_key ?? '')).toBeNull();
      }
    } finally {
      await worker.close();
    }
  });

  test('a site with more templates than are opened says which ones were left out', async () => {
    const site = await world.site();
    const paths = Array.from({ length: 42 }, (_, at) => `/part-${at}/a`);
    site.serve('/', html('Pad', words('Home')));
    site.serve('/pricing', html('Prices', words('Price')));
    site.serve('/sitemap.xml', sitemap(...paths.map((path) => [site.at(path)] as const)));
    for (const path of paths) site.serve(path, html(path, words(path)));
    await toTheEnd(site);
    const { rendered = [] } = (await read(site)) ?? {};
    expect(rendered).toHaveLength(44);
    expect(rendered.filter(({ error }) => error?.startsWith('Only the 40 templates'))).toHaveLength(4);
  });

  test('a large site is read in slices of the minute, and a slice that was cut changes nothing twice', async () => {
    const site = await world.site();
    const paths = Array.from({ length: 100 }, (_, at) => `/blog/post-${at}`);
    site.serve('/', html('Pad', words('Home')));
    site.serve('/pricing', html('Prices', words('Price')));
    site.serve('/sitemap.xml', sitemap(...paths.map((path) => [site.at(path)] as const)), {
      content_type: 'application/xml',
    });
    for (const path of paths) site.serve(path, html(path, words(path)));
    const from = world.browser.fetched.length;
    const [first] = await crawl(site);
    expect(first).toMatchObject({ outcome: 'waits' });
    expect(first?.next?.getTime()).toBe(world.app.clock.now().getTime() + minute);
    expect(fetchedSince(from, site)).toHaveLength(45);
    expect(await read(site)).toBeNull();
    const early = await rowsOf(site);
    expect(early.size).toBeGreaterThan(30);
    expect(early.size).toBeLessThan(45);

    const key = orgFileKey(org_id, 'raw', `customer_site/${site.source_id}/crawl.json`);
    const { files } = world.app.main.api.ports;
    const place = await files.get(key);
    const parts: Uint8Array[] = [];
    for await (const part of place?.body ?? []) parts.push(part);
    await later(minute);
    expect(await world.work(kind)).toMatchObject([{ outcome: 'waits' }]);
    const second = await rowsOf(site);
    // The place of the slice before: as if the worker had been cut before it wrote the new one.
    await files.put({ key, body: Buffer.concat(parts), content_type: 'application/json' });
    await toTheEnd(site);
    const rows = await rowsOf(site);
    expect(rows.size).toBe(102);
    for (const [url, row] of second) {
      expect(rows.get(url)).toMatchObject({ id: row.id, content_changed_at: null, state: 'new' });
    }
    expect((await read(site))?.pages.size).toBe(102);
  });

  test('doubles, redirects and addresses of others are no pages of their own', async () => {
    const site = await world.site();
    site.serve(
      '/',
      html(
        'Pad',
        `${words('Home')}<a href="/list?sort=up">a</a><a href="/old">b</a><a href="https://else.example/">c</a>
         <a href="/broken">d</a>`,
      ),
    );
    site.serve(
      '/list?sort=up',
      html('List', words('List'), { head: `<link rel="canonical" href="${site.at('/list')}">` }),
    );
    site.serve('/list', html('List', words('List')));
    world.browser.serve(
      site.at('/old'),
      webPage(site.at('/fresh'), html('Fresh', words('Fresh')), { redirects: 1 }),
    );
    site.gone('/broken');
    site.gone('/pricing');
    await toTheEnd(site);
    expect([...(await rowsOf(site)).keys()]).toEqual(['/', '/fresh', '/list']);
    const kept = await read(site);
    expect(kept?.pages.get(site.at('/old'))).toMatchObject({ redirects: 1, final_url: site.at('/fresh') });
    expect(kept?.pages.get(site.at('/broken'))).toMatchObject({ status: 404 });
    expect(kept?.sitemaps).toMatchObject([{ pages: 0, error: expect.any(String) }]);
  });
});

describe('the days after', () => {
  test('only what is new or newly dated is read, and a real change is dated', async () => {
    const site = await smallSite();
    site.serve(
      '/',
      html(
        'Pad',
        `${words('Home')}<a href="/guides/one">Guide one</a><a href="/guides/two">Guide two</a><a href="/pricing">Pricing</a>`,
        self(site, '/'),
      ),
    );
    await toTheEnd(site);
    const before = await rowsOf(site);
    const fact = await buildFact(world.app.build, {
      org_id,
      product_id: site.product_id,
      source_id: site.source_id,
      source_url: site.at('/guides/one'),
    });
    const other = await buildFact(world.app.build, {
      org_id,
      product_id: site.product_id,
      source_id: site.source_id,
      source_url: site.at('/pricing'),
    });
    await later(day);
    site.serve(
      '/sitemap.xml',
      sitemap(
        [site.at('/guides/one'), '2027-01-13'],
        [site.at('/guides/two'), '2027-01-13'],
        [site.at('/guides/three')],
      ),
      { content_type: 'application/xml' },
    );
    site.serve('/guides/one', html('One', words('Rewritten'), self(site, '/guides/one')));
    site.serve('/guides/three', html('Three', words('Third'), self(site, '/guides/three')));
    const from = world.browser.fetched.length;
    await later(minute * 60);
    expect(await toTheEnd(site)).toMatchObject([{ outcome: 'done' }]);
    expect(fetchedSince(from, site).sort()).toEqual([
      '/',
      '/guides/one',
      '/guides/three',
      '/guides/two',
      '/robots.txt',
      '/sitemap.xml',
    ]);
    const now = world.app.clock.now();
    const rows = await rowsOf(site);
    expect(rows.get('/guides/one')).toMatchObject({ content_changed_at: now, state: 'ok' });
    // A new date alone is no change.
    expect(rows.get('/guides/two')).toMatchObject({ content_changed_at: null, last_fetched_at: now });
    expect(rows.get('/guides/three')).toMatchObject({ content_changed_at: now, state: 'new' });
    expect(rows.get('/pricing')).toEqual(before.get('/pricing'));
    expect(await world.app.find('facts', fact.id)).toMatchObject({ source_changed_at: now });
    expect(await world.app.find('facts', other.id)).toMatchObject({ source_changed_at: null });
    const kept = await read(site);
    expect(kept?.pages.get(site.at('/guides/three'))?.markup?.title).toBe('Three');
    expect(kept?.pages.get(site.at('/pricing'))?.markup?.title).toBe('Prices');
  });

  test('a page that changed on the day it was read is read again when its date is that day', async () => {
    const site = await smallSite();
    await toTheEnd(site);
    // Five hours later, and the sitemap says the day alone.
    await later(5 * 60 * minute);
    site.serve('/sitemap.xml', sitemap([site.at('/guides/one'), '2027-01-12'], [site.at('/guides/two')]), {
      content_type: 'application/xml',
    });
    site.serve('/guides/one', html('One again', words('Rewritten')));
    await later(12 * 60 * minute);
    await toTheEnd(site);
    expect((await rowsOf(site)).get('/guides/one')).toMatchObject({
      title: 'One again',
      content_changed_at: world.app.clock.now(),
    });
    // The day is over everywhere on earth: a date that has not moved is no reason to read it any more.
    await later(day);
    await toTheEnd(site);
    const from = world.browser.fetched.length;
    await later(day);
    await toTheEnd(site);
    expect(fetchedSince(from, site)).not.toContain('/guides/one');
  });

  test('what a person set stands, and a page with an open finding stays unjudged', async () => {
    const site = await smallSite();
    const mine = await buildSitePage(world.app.build, {
      org_id,
      product_id: site.product_id,
      url: site.at('/guides/one/'),
      kind: 'comparison',
      left_alone: true,
      repo_path: 'one.md',
    });
    const two = await buildSitePage(world.app.build, {
      org_id,
      product_id: site.product_id,
      url: site.at('/guides/two'),
    });
    const audit = await buildAudit(world.app.build, { org_id, product_id: site.product_id });
    await buildAuditFinding(world.app.build, {
      org_id,
      product_id: site.product_id,
      audit_id: audit.id,
      page_id: two.id,
    });
    world.browser.serve(
      site.at('/guides/one/'),
      webPage(site.at('/guides/one'), html('One', words('First')), { redirects: 1 }),
    );
    await later(minute);
    await toTheEnd(site);
    expect(await world.app.find('site_pages', mine.id)).toMatchObject({
      url: site.at('/guides/one/'),
      kind: 'comparison',
      left_alone: true,
      repo_path: 'one.md',
      title: 'One',
      state: 'ok',
    });
    expect((await rowsOf(site)).has('/guides/one')).toBe(false);
    expect(await world.app.find('site_pages', two.id)).toMatchObject({ state: 'new', title: 'Two' });
  });
});

describe('the crawl of the next week', () => {
  test('retires a page that was gone twice or leads elsewhere, and only then', async () => {
    const site = await smallSite();
    site.serve(
      '/',
      html(
        'Pad',
        `${words('Home')}<a href="/guides/one">Guide one</a><a href="/guides/two">Guide two</a><a href="/pricing">Pricing</a>`,
        self(site, '/'),
      ),
    );
    site.serve('/pricing', html('Prices', words('Price'), self(site, '/pricing')));
    await toTheEnd(site);
    site.gone('/guides/one', 410);
    world.browser.serve(
      site.at('/guides/two'),
      webPage(site.at('/pricing'), html('Prices', words('Price')), { redirects: 1 }),
    );
    // A crawl of the days between marks nothing as gone.
    await later(day);
    await toTheEnd(site);
    expect((await rowsOf(site)).get('/guides/one')?.state).toBe('new');

    await later(6 * day);
    const [first] = await crawl(site);
    expect(first).toMatchObject({ outcome: 'waits' });
    expect((await rowsOf(site)).get('/guides/one')?.state).toBe('new');
    // One of the two is back an hour later.
    site.serve('/guides/one', html('One', words('First'), self(site, '/guides/one')));
    await later(60 * minute);
    expect(await world.work(kind)).toMatchObject([{ outcome: 'done' }]);
    const rows = await rowsOf(site);
    expect(rows.get('/guides/one')?.state).toBe('ok');
    expect(rows.get('/guides/two')).toMatchObject({
      state: 'retired',
      state_reason: `It leads to ${site.at('/pricing')}`,
    });
    expect(rows.get('/pricing')?.state).toBe('ok');
    expect(await source(site)).toMatchObject({ read_count: 3 });
  });

  test('a site that sends everybody to one notice loses no page before the week after', async () => {
    const site = await world.site();
    const paths = Array.from({ length: 12 }, (_, at) => `/blog/post-${at}`);
    site.serve('/', html('Pad', words('Home')));
    site.serve('/pricing', html('Prices', words('Price')));
    site.serve('/sitemap.xml', sitemap(...paths.map((path) => [site.at(path)] as const)));
    for (const path of paths) site.serve(path, html(path, words(path)));
    await toTheEnd(site);
    for (const path of paths) site.gone(path);
    await later(7 * day);
    await toTheEnd(site);
    const states = async () => [...(await rowsOf(site)).values()].filter(({ state }) => state === 'retired');
    expect(await states()).toHaveLength(0);
    await later(7 * day);
    await toTheEnd(site);
    expect(await states()).toHaveLength(12);
  });

  test('nor does a small site beside a larger one of the same product', async () => {
    const large = await world.site();
    const small = await world.site({ product_id: large.product_id });
    const paths = (n: number) => Array.from({ length: n }, (_, at) => `/blog/post-${at}`);
    for (const [site, n] of [
      [large, 35],
      [small, 13],
    ] as const) {
      site.serve('/', html('Pad', words('Home')));
      site.serve('/pricing', html('Prices', words('Price')));
      site.serve('/sitemap.xml', sitemap(...paths(n).map((path) => [site.at(path)] as const)));
      for (const path of paths(n)) site.serve(path, html(path, words(path)));
      await toTheEnd(site);
    }
    const notice = webPage(small.at('/maintenance'), html('Back soon', words('Back')), { redirects: 1 });
    for (const path of paths(13)) world.browser.serve(small.at(path), notice);
    await later(7 * day);
    await toTheEnd(small);
    const retired = await world.inOrg(
      sql`select url from site_pages where product_id = ${large.product_id} and state = 'retired'`,
    );
    expect(retired).toEqual([]);
  });

  test('a page without a real change for a year needs a refresh, and has it once its text changed', async () => {
    const site = await smallSite();
    site.serve(
      '/',
      html(
        'Pad',
        `${words('Home')}<a href="/guides/one">Guide one</a><a href="/guides/two">Guide two</a><a href="/pricing">Pricing</a>`,
        self(site, '/'),
      ),
    );
    await toTheEnd(site);
    await world.inOrg(sql`update site_pages set content_changed_at = '2026-05-01'
      where product_id = ${site.product_id}`);
    await world.inOrg(sql`update site_pages set left_alone = true where url = ${site.at('/')}`);
    await world.inOrg(sql`update site_pages set content_changed_at = '2026-01-01'
      where url in (${site.at('/')}, ${site.at('/guides/one')})`);
    await later(7 * day);
    await toTheEnd(site);
    const rows = await rowsOf(site);
    expect(rows.get('/guides/one')).toMatchObject({
      state: 'needs_refresh',
      state_reason: 'No real change for 12 months',
    });
    // A product page is old after half of that.
    expect(rows.get('/pricing')).toMatchObject({ state: 'needs_refresh', kind: 'product' });
    expect(rows.get('/guides/two')?.state).toBe('ok');
    expect(rows.get('/')?.state).toBe('ok');
    site.serve('/guides/one', html('One', words('Rewritten'), self(site, '/guides/one')));
    await later(7 * day);
    await toTheEnd(site);
    expect((await rowsOf(site)).get('/guides/one')).toMatchObject({ state: 'ok', state_reason: '' });
  });

  test('the files of the crawl before are gone when the new one stands', async () => {
    const site = await smallSite();
    await toTheEnd(site);
    const { files } = world.app.main.api.ports;
    const name = '20270112090000000-0000';
    const key = orgFileKey(org_id, 'raw', `customer_site/${site.source_id}/${name}.json`);
    expect(await files.get(key)).not.toBeNull();
    await later(7 * day);
    await toTheEnd(site);
    expect(await files.get(key)).toBeNull();
    expect((await read(site))?.pages.size).toBeGreaterThan(3);
  });
});

test('the files of a crawl that was left standing go when another one begins', async () => {
  const site = await world.site();
  const paths = Array.from({ length: 60 }, (_, at) => `/blog/post-${at}`);
  site.serve('/', html('Pad', words('Home')));
  site.serve('/pricing', html('Prices', words('Price')));
  site.serve('/sitemap.xml', sitemap(...paths.map((path) => [site.at(path)] as const)));
  for (const path of paths) site.serve(path, html(path, words(path)));
  expect(await crawl(site)).toMatchObject([{ outcome: 'waits' }]);
  const { files } = world.app.main.api.ports;
  const part = (n: number) =>
    orgFileKey(org_id, 'raw', `customer_site/${site.source_id}/20270112090000000-000${n}.json`);
  expect(await files.get(part(0))).not.toBeNull();
  // The slice after it wrote its pages and was cut before it wrote its place.
  await files.put({ key: part(1), body: Buffer.from('[]'), content_type: 'application/json' });
  await world.worker.pool.query('delete from graphile_worker._private_jobs');
  await later(day);
  await toTheEnd(site);
  expect(await files.get(part(0))).toBeNull();
  expect(await files.get(part(1))).toBeNull();
  expect((await read(site))?.pages.size).toBeGreaterThan(60);
});

describe('a site that says nothing', () => {
  test('that is down is tried again, marks no page, and in the end its source says so', async () => {
    const site = await smallSite();
    await toTheEnd(site);
    const before = await rowsOf(site);
    await later(7 * day);
    site.down('/');
    let ends = await crawl(site);
    expect(ends).toMatchObject([{ outcome: 'tried_again' }]);
    expect(await source(site)).toMatchObject({ read_state: 'read' });
    for (let tries = 0; tries < 8 && ends[0]?.outcome === 'tried_again'; tries += 1) {
      await later((ends[0].next?.getTime() ?? 0) - world.app.clock.now().getTime());
      ends = await world.work(kind);
    }
    expect(ends).toMatchObject([{ outcome: 'failed' }]);
    expect(await source(site)).toMatchObject({
      read_state: 'failed',
      read_error: expect.stringContaining('The site did not answer.'),
    });
    expect(await rowsOf(site)).toEqual(before);
    // The next night it is there again.
    site.serve('/', html('Pad', words('Home')));
    await later(day);
    await toTheEnd(site);
    expect(await source(site)).toMatchObject({ read_state: 'read', read_error: null });
  });

  test('that falls silent halfway keeps its place, and the next try goes on there', async () => {
    const site = await world.site();
    const paths = Array.from({ length: 60 }, (_, at) => `/blog/post-${String(at).padStart(2, '0')}`);
    site.serve('/', html('Pad', words('Home')));
    site.serve('/pricing', html('Prices', words('Price')));
    site.serve('/sitemap.xml', sitemap(...paths.map((path) => [site.at(path)] as const)));
    for (const path of paths) site.serve(path, html(path, words(path)));
    expect(await crawl(site)).toMatchObject([{ outcome: 'waits' }]);
    for (const path of ['/', ...paths]) site.down(path);
    await later(minute);
    expect(await world.work(kind)).toMatchObject([{ outcome: 'tried_again' }]);
    const from = world.browser.fetched.length;
    for (const path of ['/', ...paths]) site.serve(path, html(path, words(path)));
    await later(60 * minute);
    expect((await world.work(kind)).at(-1)).toMatchObject({ outcome: 'done' });
    // The pages of the first slice are not read again.
    expect(fetchedSince(from, site)).not.toContain(paths[0]);
    expect((await rowsOf(site)).size).toBe(62);
  });

  test('with some pages that never answer is read all the same', async () => {
    const site = await world.site();
    const paths = Array.from({ length: 10 }, (_, at) => `/blog/post-${at}`);
    site.serve('/', html('Pad', words('Home')));
    site.serve('/pricing', html('Prices', words('Price')));
    site.serve('/sitemap.xml', sitemap(...paths.map((path) => [site.at(path)] as const)));
    for (const path of paths.slice(0, 3)) site.serve(path, html(path, words(path)));
    // The home page is asked once more before the site is called down: it answers, so its pages are at fault.
    const from = world.browser.fetched.length;
    await toTheEnd(site);
    expect(fetchedSince(from, site).filter((path) => path === '/')).toHaveLength(2);
    expect((await read(site))?.pages.get(site.at('/blog/post-9'))).toMatchObject({ fault: 'unreachable' });
    expect((await rowsOf(site)).size).toBe(5);
  });

  test.each([
    ['turns the platform away', () => webPage('', 'Forbidden', { status: 403 }), 'turned the platform away'],
    [
      'asks whether a person is there',
      () => webPage('', '<title>Just a moment...</title>'),
      'whether a person is there',
    ],
    ['is no page', () => refuse.guardrail('fetch', 'Only text is read.'), 'Only text is read'],
  ])('that %s is not asked again tonight', async (_name, answer, error) => {
    const site = await world.site();
    const page = answer();
    world.browser.serve(site.at('/'), page instanceof Error ? page : { ...page, url: site.at('/') });
    expect(await crawl(site)).toMatchObject([{ outcome: 'failed' }]);
    expect(await source(site)).toMatchObject({
      read_state: 'failed',
      read_error: expect.stringContaining(error),
    });
    expect((await rowsOf(site)).size).toBe(0);
  });

  test('that closes itself to the platform is not read', async () => {
    const site = await world.site();
    site.serve('/robots.txt', 'User-agent: superseo-fetcher\nDisallow: /\n');
    site.serve('/', html('Pad', words('Home')));
    const from = world.browser.fetched.length;
    expect(await crawl(site)).toMatchObject([{ outcome: 'failed' }]);
    expect(fetchedSince(from, site)).toEqual(['/robots.txt', '/sitemap.xml']);
    expect(await source(site)).toMatchObject({ read_error: expect.stringContaining('robots.txt') });
  });

  test('that asks for less is left alone for some minutes', async () => {
    const site = await smallSite();
    site.serve('/guides/one', 'Slow down', { status: 429 });
    const [end] = await crawl(site);
    expect(end).toMatchObject({ outcome: 'waits' });
    expect(end?.next?.getTime()).toBe(world.app.clock.now().getTime() + 10 * minute);
    site.serve('/guides/one', html('One', words('First')));
    await later(10 * minute);
    expect(await world.work(kind)).toMatchObject([{ outcome: 'done' }]);
    expect((await rowsOf(site)).has('/guides/one')).toBe(true);
  });

  test('the pages of a minute that others used up are waited for, and nothing read is lost', async () => {
    const site = await smallSite();
    const again = new Date(world.app.clock.now().getTime() + 30_000);
    world.browser.serve(site.at('/guides/two'), refuse.limit('At most 60 pages a minute.', again));
    const [end] = await crawl(site);
    expect(end).toMatchObject({ outcome: 'waits', next: again });
    const from = world.browser.fetched.length;
    site.serve('/guides/two', html('Two', words('Second')));
    await later(30_000);
    expect(await world.work(kind)).toMatchObject([{ outcome: 'done' }]);
    expect(fetchedSince(from, site)).toEqual(['/guides/two']);
    expect((await rowsOf(site)).size).toBe(4);
  });
});

test('a site that was removed, or whose product is archived, is read no more', async () => {
  const site = await smallSite();
  const from = world.browser.fetched.length;
  await world.app.as.admin.ok('source.remove', { source_id: site.source_id });
  expect(await crawl(site)).toMatchObject([{ outcome: 'done' }]);
  const other = await smallSite();
  await world.inOrg(sql`update products set state = 'archived' where id = ${other.product_id}`);
  expect(await crawl(other)).toMatchObject([{ outcome: 'done' }]);
  expect(world.browser.fetched.length).toBe(from);
});

describe('crawlFindings integration', () => {
  test('persists size, redirects, internal_links, dates_honest, and server_rendered findings and closes fixed ones', async () => {
    const site = await world.site();
    site.serve('/robots.txt', 'User-agent: *\n');
    site.serve(
      '/sitemap.xml',
      sitemap(
        [site.at('/')],
        [site.at('/heavy')],
        [site.at('/chain')],
        [site.at('/bare')],
        [site.at('/orphan')],
        [site.at('/dishonest'), '2027-01-02'],
      ),
      { content_type: 'application/xml' },
    );
    site.serve(
      '/',
      html('Pad', `${words('Home')}<a href="/bare">click here</a><a href="/dishonest">Honest guide</a>`),
    );
    const heavyPadding = 'x'.repeat(2 * 1024 * 1024 + 64);
    site.serve('/heavy', html('Heavy', `${words('Heavy')}<p>${heavyPadding}</p>`));
    world.browser.serve(
      site.at('/chain'),
      webPage(site.at('/final'), html('Final', words('Final')), { redirects: 2 }),
    );
    site.serve('/bare', html('Bare', words('Bare')));
    site.serve('/orphan', html('Orphan', words('Orphan')));
    site.serve('/dishonest', html('Dishonest', words('Same body')));
    await toTheEnd(site);

    const findingsOf = (product_id: string) =>
      world.inOrg(sql<{
        check: string;
        result: string;
        state: string;
        page_id: string | null;
        url: string | null;
        template: string | null;
      }>`
        select f."check", f.result, f.state, f.page_id, p.url, f.template
        from audit_findings f
        left join site_pages p on p.org_id = f.org_id and p.id = f.page_id
        where f.product_id = ${product_id}
        order by f."check", coalesce(p.url, f.template)`);

    const firstRows = await findingsOf(site.product_id);
    const failedKeys = firstRows
      .filter(({ result }) => result === 'fail')
      .map(({ check, url, template }) => `${check}:${(url ?? template ?? '').replace(site.origin, '')}`);
    expect(failedKeys).toContain('size:/heavy');
    expect(failedKeys).toContain('redirects:/chain');
    expect(failedKeys).toContain('internal_links:/bare');
    expect(failedKeys).toContain('internal_links:/orphan');
    expect(failedKeys).toContain('internal_links:/heavy');
    expect(failedKeys).toContain('internal_links:/final');
    const keptFirst = await read(site);
    expect(keptFirst?.summary).toMatchObject({
      size: 1,
      redirects: 1,
      internal_links: expect.any(Number),
      dates_honest: 0,
    });
    expect(keptFirst?.summary?.internal_links).toBeGreaterThanOrEqual(2);

    // Move lastmod without changing content, and add a descriptive link to /orphan so it becomes fixed.
    await later(day);
    site.serve(
      '/sitemap.xml',
      sitemap(
        [site.at('/')],
        [site.at('/heavy')],
        [site.at('/chain')],
        [site.at('/bare')],
        [site.at('/orphan')],
        [site.at('/dishonest'), '2027-01-13'],
      ),
      { content_type: 'application/xml' },
    );
    site.serve(
      '/',
      html(
        'Pad',
        `${words('Home')}<a href="/bare">Read bare page</a><a href="/orphan">Read orphan guide</a><a href="/dishonest">Honest guide</a>`,
      ),
    );
    await toTheEnd(site);

    const secondRows = await findingsOf(site.product_id);
    expect(
      secondRows.find(({ check, url }) => check === 'dates_honest' && url === site.at('/dishonest')),
    ).toMatchObject({ result: 'fail', state: 'open' });
    expect(
      secondRows.find(({ check, url }) => check === 'internal_links' && url === site.at('/orphan')),
    ).toMatchObject({ result: 'pass', state: 'fixed' });
    expect((await read(site))?.summary?.dates_honest).toBe(1);

    // Verify server_rendered finding when browser-rendered text far exceeds initial HTML.
    const spa = await world.site();
    spa.serve('/robots.txt', 'User-agent: *\n');
    spa.serve('/sitemap.xml', sitemap([spa.at('/')]), { content_type: 'application/xml' });
    spa.serve(
      '/',
      '<html><head><title>App</title></head><body><div id="root"></div><script src="/app.js"></script></body></html>',
    );
    const { id: task_id } = await buildTask(world.app.build, { org_id, product_id: spa.product_id });
    const worker = await createTestWorker(world.app, { jobs: [opensWith({ task_id })] });
    try {
      world.browser.answer(() => ({
        title: 'App',
        tree: `document "App"\n  main "${'rendered content '.repeat(30)}"`,
      }));
      await worker.add(kind, payloadOf(spa));
      await world.browser.workThrough(worker);
      const spaFindings = await findingsOf(spa.product_id);
      expect(
        spaFindings.find(({ check, url }) => check === 'server_rendered' && url === spa.at('/')),
      ).toMatchObject({
        result: 'fail',
        state: 'open',
      });
      expect(
        (await readCrawl(world.app.main.api.ports.files, org_id, spa.source_id))?.summary?.server_rendered,
      ).toBe(1);
    } finally {
      await worker.close();
    }
  });

  test('keeps historical finished audit snapshots immutable and closes stale findings only on complete whole crawls', async () => {
    const { jobCall } = await import('../src/api.ts');
    const { recordCrawlFindings } = await import('../src/site_jobs/findings.ts');
    const { readState, writePart, writeState } = await import('../src/site_jobs/store.ts');
    const fakeCtx = {
      ports: world.app.main.api.ports,
      inOrg: <Result>(orgId: string, work: (call: ReturnType<typeof jobCall>) => Promise<Result>) =>
        world.app.main.api.database.transaction({ kind: 'job', app: 'app', orgId }, (trx) =>
          work(
            jobCall({
              trx,
              jobKind: kind,
              orgId,
              clock: world.app.clock,
              ids: world.app.main.api.ids,
              jobs: world.app.main.api.ports.jobs,
            }),
          ),
        ),
    } as never;
    const site = await world.site();
    site.serve('/robots.txt', 'User-agent: *\n');
    site.serve('/sitemap.xml', sitemap([site.at('/')], [site.at('/vanish')], [site.at('/turn404')]), {
      content_type: 'application/xml',
    });
    site.serve('/', html('Pad', words('Home')));
    site.serve('/vanish', html('Vanish', words('Vanish')));
    site.serve('/turn404', html('Turn404', words('Turn404')));

    // Seed a finished Auditor search audit snapshot that must remain immutable.
    const historicalRun = await buildRun(world.app.build, {
      org_id,
      product_id: site.product_id,
      agent_type: 'auditor',
      state: 'done',
    });
    const historicalAudit = await buildAudit(world.app.build, {
      org_id,
      product_id: site.product_id,
      source_id: site.source_id,
      engine: 'search',
      run_id: historicalRun.id,
      finished_at: new Date('2027-01-10T00:00:00Z'),
    });
    const historicalFinding = await buildAuditFinding(world.app.build, {
      org_id,
      product_id: site.product_id,
      audit_id: historicalAudit.id,
      engine: 'search',
      check: 'titles',
      result: 'fail',
      state: 'open',
      template: site.at('/vanish'),
    });
    const originalResults = [{ finding_id: historicalFinding.id, result: 'fail' }];
    await world.inOrg(
      sql`update audits set results = ${JSON.stringify(originalResults)}::jsonb where id = ${historicalAudit.id}`,
    );

    await toTheEnd(site);

    const findingsOf = (product_id: string) =>
      world.inOrg(sql<{
        check: string;
        result: string;
        state: string;
        url: string | null;
        template: string | null;
      }>`
        select f."check", f.result, f.state, p.url, f.template
        from audit_findings f
        left join site_pages p on p.org_id = f.org_id and p.id = f.page_id
        where f.product_id = ${product_id}
        order by f."check", coalesce(p.url, f.template)`);

    const initial = await findingsOf(site.product_id);
    expect(
      initial.find(({ check, url }) => check === 'internal_links' && url === site.at('/vanish')),
    ).toMatchObject({ result: 'fail', state: 'open' });
    expect(
      initial.find(({ check, url }) => check === 'internal_links' && url === site.at('/turn404')),
    ).toMatchObject({ result: 'fail', state: 'open' });
    expect((await world.app.find('audits', historicalAudit.id))?.results).toEqual(originalResults);

    // Replace stored crawl with only `/` (without /vanish) and `/turn404` as 404, first marked partial (`is_cut: true`).
    const { files } = world.app.main.api.ports;
    const state = await readState(files, org_id, site.source_id);
    const crawl = await read(site);
    const home = crawl?.pages.get(site.at('/'));
    const turn404 = crawl?.pages.get(site.at('/turn404'));
    if (state.kept === null || home === undefined || turn404 === undefined) {
      throw new Error('Expected initial crawl state with home and turn404');
    }
    const nextStartedAt = new Date(world.app.clock.now().getTime() + day).toISOString();
    const partKey = await writePart(files, org_id, site.source_id, { started_at: nextStartedAt, n: 0 }, [
      { ...home, markup: home.markup === null ? null : { ...home.markup, links: [] } },
      { ...turn404, status: 404, markup: null },
    ]);
    await writeState(files, org_id, site.source_id, {
      running: null,
      kept: { ...state.kept, started_at: nextStartedAt, parts: [partKey], is_cut: true },
    });
    const partialSource = {
      org_id,
      product_id: site.product_id,
      source_id: site.source_id,
      url: site.at('/'),
    };
    // Partial crawl must NOT close stale findings.
    await recordCrawlFindings(fakeCtx, partialSource, {
      isWhole: true,
      auditStartedAt: new Date(nextStartedAt),
    });
    const afterPartial = await findingsOf(site.product_id);
    expect(
      afterPartial.find(({ check, url }) => check === 'internal_links' && url === site.at('/vanish')),
    ).toMatchObject({ state: 'open' });
    expect(
      afterPartial.find(({ check, url }) => check === 'internal_links' && url === site.at('/turn404')),
    ).toMatchObject({ state: 'open' });

    // Non-whole crawl must NOT close stale findings either.
    await writeState(files, org_id, site.source_id, {
      running: null,
      kept: { ...state.kept, started_at: nextStartedAt, parts: [partKey], is_cut: false },
    });
    await recordCrawlFindings(fakeCtx, partialSource, {
      isWhole: false,
      auditStartedAt: new Date(nextStartedAt),
    });
    const afterIncremental = await findingsOf(site.product_id);
    expect(
      afterIncremental.find(({ check, url }) => check === 'internal_links' && url === site.at('/vanish')),
    ).toMatchObject({ state: 'open' });

    // Completed whole crawl closes stale crawl findings for vanished and 404 pages, leaving Auditor checks alone.
    await recordCrawlFindings(fakeCtx, partialSource, {
      isWhole: true,
      auditStartedAt: new Date(nextStartedAt),
    });
    const afterWhole = await findingsOf(site.product_id);
    expect(
      afterWhole.find(({ check, url }) => check === 'internal_links' && url === site.at('/vanish')),
    ).toMatchObject({ result: 'not_applicable', state: 'fixed' });
    expect(
      afterWhole.find(({ check, url }) => check === 'internal_links' && url === site.at('/turn404')),
    ).toMatchObject({ result: 'not_applicable', state: 'fixed' });
    expect(
      afterWhole.find(({ check, template }) => check === 'titles' && template === site.at('/vanish')),
    ).toMatchObject({ state: 'open' });
    expect((await world.app.find('audits', historicalAudit.id))?.results).toEqual(originalResults);
  });

  test('closes stale findings when a complete whole crawl has no failing findings for vanished pages', async () => {
    const { jobCall } = await import('../src/api.ts');
    const { recordCrawlFindings } = await import('../src/site_jobs/findings.ts');
    const { writePart, writeState } = await import('../src/site_jobs/store.ts');
    const { files } = world.app.main.api.ports;
    const fakeCtx = {
      ports: world.app.main.api.ports,
      inOrg: <Result>(orgId: string, work: (call: ReturnType<typeof jobCall>) => Promise<Result>) =>
        world.app.main.api.database.transaction({ kind: 'job', app: 'app', orgId }, (trx) =>
          work(
            jobCall({
              trx,
              jobKind: kind,
              orgId,
              clock: world.app.clock,
              ids: world.app.main.api.ids,
              jobs: world.app.main.api.ports.jobs,
            }),
          ),
        ),
    } as never;
    const site = await world.site();
    const priorAudit = await buildAudit(world.app.build, {
      org_id,
      product_id: site.product_id,
      source_id: site.source_id,
      engine: 'search',
      run_id: null,
      started_at: new Date('2027-01-11T00:00:00Z'),
      finished_at: new Date('2027-01-11T00:01:00Z'),
    });
    const staleFinding = await buildAuditFinding(world.app.build, {
      org_id,
      product_id: site.product_id,
      audit_id: priorAudit.id,
      engine: 'search',
      check: 'size',
      result: 'fail',
      state: 'open',
      template: site.at('/gone-heavy'),
    });
    await world.inOrg(
      sql`update audits set results = ${JSON.stringify([{ finding_id: staleFinding.id, result: 'fail' }])}::jsonb where id = ${priorAudit.id}`,
    );
    const startedAt = '2027-01-12T00:00:00.000Z';
    const cleanPart = await writePart(files, org_id, site.source_id, { started_at: startedAt, n: 0 }, [
      {
        url: site.at('/'),
        fetched_at: startedAt,
        status: 200,
        fault: null,
        final_url: site.at('/'),
        redirects: 0,
        content_type: 'text/html',
        bytes: 100,
        in_sitemap: true,
        lastmod: null,
        markup: null,
      },
    ]);
    await writeState(files, org_id, site.source_id, {
      running: null,
      kept: {
        started_at: startedAt,
        ended_at: startedAt,
        last_started_at: startedAt,
        site: { hosts: [new URL(site.origin).host], folder: '/' },
        robots: {},
        sitemaps: [],
        seen: [site.at('/')],
        parts: [cleanPart],
        is_cut: false,
        gone: [],
        rendered: [],
      },
    });
    const siteSource = { org_id, product_id: site.product_id, source_id: site.source_id, url: site.at('/') };
    await recordCrawlFindings(fakeCtx, siteSource, { isWhole: true, auditStartedAt: new Date(startedAt) });
    expect(await world.app.find('audit_findings', staleFinding.id)).toMatchObject({
      result: 'not_applicable',
      state: 'fixed',
    });
    expect((await world.app.find('audits', priorAudit.id))?.results).toEqual([
      { finding_id: staleFinding.id, result: 'fail' },
    ]);
  });

  test('deduplicates findings when www and trailing-slash URL variants both appear in a crawl', async () => {
    const { jobCall } = await import('../src/api.ts');
    const { recordCrawlFindings } = await import('../src/site_jobs/findings.ts');
    const { writePart, writeState } = await import('../src/site_jobs/store.ts');
    const { files } = world.app.main.api.ports;
    const fakeCtx = {
      ports: world.app.main.api.ports,
      inOrg: <Result>(orgId: string, work: (call: ReturnType<typeof jobCall>) => Promise<Result>) =>
        world.app.main.api.database.transaction({ kind: 'job', app: 'app', orgId }, (trx) =>
          work(
            jobCall({
              trx,
              jobKind: kind,
              orgId,
              clock: world.app.clock,
              ids: world.app.main.api.ids,
              jobs: world.app.main.api.ports.jobs,
            }),
          ),
        ),
    } as never;
    const site = await world.site();
    const startedAt = '2027-01-12T00:00:00.000Z';
    const base = {
      fetched_at: startedAt,
      status: 200,
      fault: null,
      redirects: 0,
      content_type: 'text/html',
      bytes: 3 * 1024 * 1024,
      in_sitemap: true,
      lastmod: null,
      markup: null,
    };
    const part = await writePart(files, org_id, site.source_id, { started_at: startedAt, n: 0 }, [
      { ...base, url: 'https://www.example.com/page/', final_url: 'https://www.example.com/page/' },
      { ...base, url: 'https://example.com/page', final_url: 'https://example.com/page' },
    ]);
    await writeState(files, org_id, site.source_id, {
      running: null,
      kept: {
        started_at: startedAt,
        ended_at: startedAt,
        last_started_at: startedAt,
        site: { hosts: ['example.com', 'www.example.com'], folder: '/' },
        robots: {},
        sitemaps: [],
        seen: ['https://www.example.com/page/', 'https://example.com/page'],
        parts: [part],
        is_cut: false,
        gone: [],
        rendered: [],
      },
    });
    const siteSource = { org_id, product_id: site.product_id, source_id: site.source_id, url: site.at('/') };
    await recordCrawlFindings(fakeCtx, siteSource, { isWhole: true, auditStartedAt: new Date(startedAt) });
    const rows = await world.inOrg(sql<{
      check: string;
      result: string;
      state: string;
      template: string | null;
    }>`
      select "check", result, state, template from audit_findings
      where product_id = ${site.product_id} order by "check", template`);
    expect(rows).toEqual([
      { check: 'redirects', result: 'pass', state: 'open', template: 'https://www.example.com/page/' },
      { check: 'size', result: 'fail', state: 'open', template: 'https://www.example.com/page/' },
    ]);
  });
});
