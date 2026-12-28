import { describe, expect, it } from 'vitest';
import {
  crawlFindings,
  listingFindings,
  normalizePageKey,
  pageFindings,
  readmeFindings,
  robotsFindings,
  sitemapFindings,
} from '../src/types/auditor/checks.ts';
import { normalizePageKey as reExportedNormalizePageKey } from '../src/types/auditor/index.ts';
import { id, outside, quote, readAt, useTypes } from './typed.ts';
import { ok, refused } from './world.ts';

const site = 'https://swap.example/';
const at = (text: string, url = site) => ({ url, status: 200, block: outside(url, text) });
const good = `<html><head><title>Swap</title><link rel="canonical" href="${site}"></head><body><h1>Swap</h1></body></html>`;
/** The checks that left something to do. */
const checks = (found: readonly { check: string; result: string }[]) =>
  found.filter(({ result }) => result === 'fail' || result === 'warn').map(({ check }) => check);
const results = (found: readonly { check: string; result: string }[]) =>
  Object.fromEntries(found.map(({ check, result }) => [check, result]));

describe('what code finds', () => {
  it('has nothing to say about a sound page', () => {
    expect(results(pageFindings(at(good)))).toEqual({
      indexable: 'pass',
      canonical: 'pass',
      titles: 'pass',
      size: 'pass',
      markup_valid: 'not_applicable',
      rating_honest: 'not_applicable',
    });
    const markup = '<script type="application/ld+json">{"@type":"Organization"}</script>';
    expect(results(pageFindings(at(good.replace('</head>', `${markup}</head>`))))).toMatchObject({
      markup_valid: 'pass',
      rating_honest: 'pass',
    });
  });
  it('says of a page that answers an error that the rest could not be checked, and why', () => {
    const found = pageFindings({ ...at(good), status: 500 });
    expect(results(found)).toEqual({
      indexable: 'fail',
      canonical: 'could_not_check',
      titles: 'could_not_check',
      markup_valid: 'could_not_check',
      rating_honest: 'could_not_check',
      size: 'could_not_check',
    });
    expect(found.at(-1)).toMatchObject({ result_reason: 'The page answers 500.', fix: null });
  });
  it('flags oversized HTML and redirect chains longer than one hop', () => {
    const found = pageFindings({ ...at(good), bytes: 2 * 1024 * 1024 + 1, redirects: 2 });
    expect(checks(found)).toEqual(['size', 'redirects']);
    expect(results(pageFindings({ ...at(good), bytes: 2 * 1024 * 1024, redirects: 1 }))).toMatchObject({
      size: 'pass',
      redirects: 'pass',
    });
  });
  it('finds a page that asks not to be indexed, and quotes the tag', () => {
    const [finding] = pageFindings(
      at(good.replace('<head>', '<head><meta name="robots" content="noindex">')),
    );
    expect(finding).toMatchObject({ check: 'indexable', severity: 'serious', evidence: { address: site } });
    expect(finding?.evidence.passage?.quote).toContain('noindex');
  });
  it('finds a missing, a double and a relative canonical, a second title and markup that does not parse', () => {
    const canonical = `<link rel="canonical" href="${site}">`;
    expect(checks(pageFindings(at(good.replace(canonical, ''))))).toEqual(['canonical']);
    expect(checks(pageFindings(at(good.replace(canonical, canonical + canonical))))).toEqual(['canonical']);
    expect(checks(pageFindings(at(good.replace(site, '/home'))))).toEqual(['canonical']);
    expect(checks(pageFindings(at(good.replace('<head>', '<head><title>Two</title>'))))).toEqual(['titles']);
    const broken = '<script type="application/ld+json">{"@type":</script>';
    expect(checks(pageFindings(at(good.replace('</head>', `${broken}</head>`))))).toEqual(['markup_valid']);
  });
  it('knows which crawler a robots.txt closes the site to', () => {
    const origin = 'https://swap.example';
    const map = `Sitemap: ${origin}/sitemap.xml`;
    const robots = (text: string) => robotsFindings(at(text), origin);
    expect(robots(`User-agent: *\nDisallow: /admin\n${map}`)).toMatchObject([{ result: 'pass' }]);
    expect(robots(`User-agent: GPTBot\nDisallow: /\n${map}`)).toMatchObject([{ result: 'pass' }]);
    expect(robots(`User-agent: *\nDisallow: /\n\nUser-agent: Googlebot\nAllow: /\n${map}`)[0]?.what).toBe(
      'It closes the site to bingbot and oai-searchbot and perplexitybot and claude-searchbot.',
    );
    expect(robots(`User-agent: OAI-SearchBot\nDisallow: /\n${map}`)[0]).toMatchObject({
      check: 'robots',
      result: 'fail',
      what: 'It closes the site to oai-searchbot.',
    });
    expect(robots(`User-agent: PerplexityBot\nDisallow: /\n${map}`)[0]).toMatchObject({
      check: 'robots',
      result: 'fail',
      what: 'It closes the site to perplexitybot.',
    });
    expect(robots(`User-agent: Claude-SearchBot\nDisallow: /\n${map}`)[0]).toMatchObject({
      check: 'robots',
      result: 'fail',
      what: 'It closes the site to claude-searchbot.',
    });
    expect(sitemapFindings(at('<html>'), origin)[0]).toMatchObject({ check: 'sitemap', result: 'fail' });
  });
  it('checks crawl-graph size, redirects, server rendering, internal links, and honest dates', () => {
    const origin = 'https://swap.example';
    const found = crawlFindings([
      {
        url: `${origin}/`,
        is_home: true,
        status: 200,
        bytes: 2 * 1024 * 1024 + 10,
        redirects: 2,
        raw_text_length: 40,
        rendered_text_length: 800,
        links: [{ url: `${origin}/bare`, text: 'click here' }],
        content_hash: 'same',
        previous_content_hash: 'same',
        lastmod_declared: '2026-12-20T00:00:00Z',
        previous_lastmod_declared: '2026-12-01T00:00:00Z',
      },
      { url: `${origin}/bare`, status: 200, links: [] },
      { url: `${origin}/orphan`, status: 200, links: [] },
    ]);
    expect(
      found.filter(({ result }) => result === 'fail').map((one) => `${one.check}:${one.evidence.address}`),
    ).toEqual([
      `size:${origin}/`,
      `redirects:${origin}/`,
      `server_rendered:${origin}/`,
      `dates_honest:${origin}/`,
      `internal_links:${origin}/bare`,
      `internal_links:${origin}/orphan`,
    ]);
    const clean = crawlFindings([
      {
        url: `${origin}/`,
        is_home: true,
        status: 200,
        bytes: 1024,
        redirects: 0,
        raw_text_length: 500,
        rendered_text_length: 600,
        links: [{ url: `${origin}/pricing`, text: 'See pricing plans' }],
        content_hash: 'new',
        previous_content_hash: 'old',
        lastmod_declared: '2026-12-20T00:00:00Z',
        previous_lastmod_declared: '2026-12-01T00:00:00Z',
      },
      { url: `${origin}/pricing`, status: 200, links: [] },
    ]);
    expect(checks(clean)).toEqual([]);
  });
  it('normalizes canonical page keys consistently across www, scheme, query, fragment, index files, and trailing slashes', () => {
    expect(reExportedNormalizePageKey).toBe(normalizePageKey);
    const variants = [
      'https://www.example.com/page/',
      'https://example.com/page',
      'http://EXAMPLE.COM/page/?utm_source=x#top',
      'https://www.example.com/page/index.html',
      'https://example.com/page/index.php/',
    ];
    for (const variant of variants) expect(normalizePageKey(variant)).toBe('example.com/page');
    expect(normalizePageKey('https://www.example.com/')).toBe('example.com');
    expect(normalizePageKey('https://example.com/index.htm')).toBe('example.com');
    expect(normalizePageKey('README.md')).toBe('README.md');

    const found = crawlFindings([
      {
        url: 'https://www.example.com/',
        is_home: true,
        status: 200,
        links: [{ url: 'https://www.example.com/page/?ref=home#nav', text: 'Read the full page' }],
      },
      { url: 'https://example.com/page', status: 200, links: [] },
    ]);
    expect(found).toContainEqual(
      expect.objectContaining({
        check: 'internal_links',
        result: 'pass',
        evidence: expect.objectContaining({ address: 'https://example.com/page' }),
      }),
    );
  });
  it('finds a README with no install line and a listing that repeats a word more than 5 times', () => {
    expect(checks(readmeFindings(outside('README.md', '# Swap\nIt swaps.')))).toEqual(['readme_install']);
    expect(readmeFindings(outside('README.md', '# Swap\n```\nbrew install swap\n```'))).toMatchObject([
      { check: 'readme_install', result: 'pass' },
    ]);
    const listing = (times: number) =>
      listingFindings({}, site, [outside(`${site}, the field description`, 'terminal '.repeat(times))]);
    expect(results(listing(5))).toEqual({ listing_fields: 'pass', keyword_repeats: 'pass' });
    expect(checks(listing(6))).toEqual(['keyword_repeats']);
  });
  it('matches the words of a listing to their fields, and finds the fields that are empty', () => {
    const field = (name: string, text: string) => outside(`${site}, the field ${name}`, text);
    const blocks = [
      field('title', 'terminal '.repeat(9)),
      field('description', 'Runs a terminal beside the notes.'),
    ];
    const found = listingFindings({ subtitle: '', price_micros: 0 }, site, blocks);
    expect(results(found)).toEqual({ listing_fields: 'fail', keyword_repeats: 'pass' });
    expect(found[0]).toMatchObject({ what: 'The field subtitle is empty.', fix: 'listing_edit' });
    const stuffed = listingFindings({}, site, [
      blocks[0] as never,
      field('description', 'vim '.repeat(2) + 'notes '.repeat(6)),
    ]);
    expect(stuffed[0]?.evidence.passage).toMatchObject({ source: `${site}, the field description` });
    // The listing was not read by a collector yet: its page is one text with no fields.
    expect(results(listingFindings({}, site, [outside(site, 'Runs a terminal.')]))).toEqual({
      keyword_repeats: 'pass',
      listing_fields: 'could_not_check',
    });
  });
});

describe('the Auditor', () => {
  const types = useTypes();
  const source_id = id();
  const brief = { source_id, engine: 'search' };
  const pages = (home: string) => ({
    'source.list': { items: [{ id: source_id, kind: 'site', url: site }] },
    'browser.fetch': ({ input }: { input: unknown }) => {
      const { url } = input as { url: string };
      if (url.endsWith('robots.txt')) {
        return ok({ status: 200 }, { outside: [outside(url, `User-agent: *\nSitemap: ${site}sitemap.xml`)] });
      }
      return ok(
        { status: 200 },
        { outside: [outside(url, url.endsWith('.xml') ? '<urlset></urlset>' : home)] },
      );
    },
  });
  const found = (run: { result: unknown }) =>
    (
      run.result as {
        value: { findings: { check: string; what: string; result: string; evidence: { address: string } }[] };
      }
    ).value.findings;
  const pagesRead = (run: { result: unknown }) =>
    (run.result as { value: { pages_read: number } }).value.pages_read;
  const own = {
    check: 'site_identity',
    result: 'warn',
    result_reason: null,
    template: null,
    severity: 'minor',
    what: 'No page names the people behind it.',
    evidence: { address: site, passage: quote(site, 'Swap'), screenshot_file_id: null },
    fix: 'person',
  };

  it('keeps what code found beside what the model adds', async () => {
    types.answers(pages(good.replace('<h1>Swap</h1>', '')));
    types.world.script('auditor.check', { output: { findings: [own] } });
    const run = await types.run('auditor', brief);
    expect(checks(found(run))).toEqual(['titles', 'site_identity']);
    expect(results(found(run))).toMatchObject({ canonical: 'pass', robots: 'pass', sitemap: 'pass' });
    expect(pagesRead(run)).toBe(1);
    expect(types.shown('auditor.check')).toContain('exactly one main heading');
  });
  it('counts the pages that the model opened, and lets a defect that only a reader sees stand over a pass', async () => {
    types.answers({
      ...pages(good),
      'source.read': {
        source_id,
        kind: 'site',
        path: `${site}pricing`,
        address: `${site}pricing`,
        read_at: readAt,
        fields: null,
        is_cut: false,
      },
    });
    const empty = { ...own, check: 'titles', what: 'The title says nothing.', template: 'layouts/base.html' };
    types.world.script(
      'auditor.check',
      { toolCalls: [{ name: 'source__read', input: { source_id, path: '/pricing' } }] },
      { output: { findings: [empty] } },
    );
    const run = await types.run('auditor', brief);
    expect(pagesRead(run)).toBe(2);
    expect(found(run).filter(({ check }) => check === 'titles')).toEqual([empty]);
  });
  it('sends a check back that could not be made and does not say why', async () => {
    types.answers(pages(good));
    const unread = { ...own, result: 'could_not_check', fix: null };
    types.world.script(
      'auditor.check',
      { output: { findings: [unread] } },
      { output: { findings: [{ ...unread, result_reason: 'No page is about people.' }] } },
    );
    const run = await types.run('auditor', brief);
    expect(found(run).at(-1)).toMatchObject({ result_reason: 'No page is about people.' });
    expect(types.shown('auditor.check')).toContain('gives no result_reason');
  });
  it('reports what code found where the model gives nothing usable, and says that it is partial', async () => {
    types.answers(pages(good.replace('<h1>Swap</h1>', '')));
    types.world.script('auditor.check', { output: { nothing: true } });
    const run = await types.run('auditor', brief);
    expect(run.run).toMatchObject({ state: 'done', partial: true });
    expect(checks(found(run))).toEqual(['titles']);
  });
  it('names the image that a release made out of date, and no image that it was not given', async () => {
    const [shot, unknown] = [id(), id()];
    types.answers({
      ...pages(good),
      'asset.list': {
        items: [
          { id: shot, kind: 'social_preview', name: 'The home page', locale: null, shows_version: '1.4' },
        ],
      },
    });
    const old = { ...own, check: 'assets_current', what: 'Version 1.5 has another menu.' };
    types.world.script(
      'auditor.check',
      { output: { findings: [{ ...old, asset_id: unknown }] } },
      { output: { findings: [{ ...old, asset_id: shot }] } },
    );
    const run = await types.run('auditor', brief);
    expect(found(run).at(-1)).toMatchObject({ check: 'assets_current', asset_id: shot });
    expect(types.shown('auditor.check')).toContain('It shows version 1.4.');
    expect(types.shown('auditor.check')).toContain('names an asset that is not listed');
  });
  it('strips an unknown asset_id when the model repeats it on the second attempt', async () => {
    const [shot, unknown] = [id(), id()];
    types.answers({
      ...pages(good),
      'asset.list': {
        items: [
          { id: shot, kind: 'social_preview', name: 'The home page', locale: null, shows_version: '1.4' },
        ],
      },
    });
    const old = { ...own, check: 'assets_current', what: 'Version 1.5 has another menu.' };
    types.world.script('auditor.check', { output: { findings: [{ ...old, asset_id: unknown }] } });
    const run = await types.run('auditor', brief);
    expect(types.world.asked('auditor.check')).toHaveLength(2);
    expect(found(run).at(-1)).not.toHaveProperty('asset_id');
  });
  it('finds no defect on a clean surface', async () => {
    types.answers(pages(good));
    types.world.script('auditor.check', { output: { findings: [] } });
    expect(checks(found(await types.run('auditor', brief)))).toEqual([]);
  });
  it('runs crawlFindings across linked and sitemap-listed pages and deduplicates results', async () => {
    const sitemapXml = `<urlset><url><loc>${site}</loc></url><url><loc>${site}orphan</loc></url><url><loc>${site}heavy</loc></url><url><loc>${site}chain</loc></url></urlset>`;
    const homeWithBare = good.replace(
      '</body>',
      `<a href="/bare">click here</a><a href="/heavy">Download report</a><a href="/chain">Old guide</a></body>`,
    );
    types.answers({
      'source.list': { items: [{ id: source_id, kind: 'site', url: site }] },
      'browser.fetch': ({ input }: { input: unknown }) => {
        const { url } = input as { url: string };
        if (url.endsWith('robots.txt')) {
          return ok(
            { status: 200 },
            { outside: [outside(url, `User-agent: *\nSitemap: ${site}sitemap.xml`)] },
          );
        }
        if (url.endsWith('.xml')) {
          return ok({ status: 200 }, { outside: [outside(url, sitemapXml)] });
        }
        if (url.endsWith('/heavy')) {
          return ok(
            { status: 200, bytes: 2 * 1024 * 1024 + 100, redirects: 0 },
            { outside: [outside(url, good.replaceAll(site, url))] },
          );
        }
        if (url.endsWith('/chain')) {
          return ok(
            { status: 200, bytes: 200, redirects: 2 },
            { outside: [outside(url, good.replaceAll(site, url))] },
          );
        }
        if (url.endsWith('/bare') || url.endsWith('/orphan')) {
          return ok(
            { status: 200, bytes: 200, redirects: 0 },
            { outside: [outside(url, good.replaceAll(site, url))] },
          );
        }
        return ok({ status: 200, bytes: 200, redirects: 0 }, { outside: [outside(url, homeWithBare)] });
      },
    });
    types.world.script('auditor.check', { output: { findings: [] } });
    const run = await types.run('auditor', brief);
    const all = found(run);
    const failedKeys = all
      .filter(({ result }) => result === 'fail' || result === 'warn')
      .map(({ check, evidence }) => `${check}:${evidence.address}`);
    expect(failedKeys).toContain(`size:${site}heavy`);
    expect(failedKeys).toContain(`redirects:${site}chain`);
    expect(failedKeys).toContain(`internal_links:${site}bare`);
    expect(failedKeys).toContain(`internal_links:${site}orphan`);
    // Home size/redirects passes are deduplicated across pageFindings and crawlFindings.
    expect(all.filter(({ check, evidence }) => check === 'size' && evidence.address === site)).toHaveLength(
      1,
    );
    expect(pagesRead(run)).toBe(5);
  });
  it('deduplicates code and model findings when addresses differ only by www or trailing slash', async () => {
    types.answers(pages(good));
    const dup = {
      ...own,
      check: 'canonical',
      result: 'warn',
      what: 'Canonical points elsewhere.',
      evidence: {
        address: 'https://www.swap.example/',
        passage: quote(site, 'Swap'),
        screenshot_file_id: null,
      },
    };
    types.world.script('auditor.check', { output: { findings: [dup] } });
    const run = await types.run('auditor', brief);
    const canonicals = found(run).filter(({ check }) => check === 'canonical');
    expect(canonicals).toHaveLength(1);
    expect(canonicals[0]).toMatchObject({ result: 'warn', what: 'Canonical points elsewhere.' });
  });
  it('makes one finding of a surface that cannot be reached', async () => {
    types.answers({ ...pages(good), 'browser.fetch': () => refused() });
    types.world.script('auditor.check', { output: { findings: [] } });
    const findings = found(await types.run('auditor', brief));
    expect(findings).toMatchObject([{ check: 'reachable', result: 'could_not_check' }]);
  });
});
