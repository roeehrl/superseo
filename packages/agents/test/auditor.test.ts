import { describe, expect, it } from 'vitest';
import {
  listingFindings,
  pageFindings,
  readmeFindings,
  robotsFindings,
  sitemapFindings,
} from '../src/types/auditor/checks.ts';
import { id, outside, quote, useTypes } from './typed.ts';
import { ok, refused } from './world.ts';

const site = 'https://swap.example/';
const at = (text: string, url = site) => ({ url, status: 200, block: outside(url, text) });
const good = `<html><head><title>Swap</title><link rel="canonical" href="${site}"></head><body><h1>Swap</h1></body></html>`;
const checks = (found: readonly { check: string }[]) => found.map(({ check }) => check);

describe('what code finds', () => {
  it('has nothing to say about a sound page', () => {
    expect(pageFindings(at(good))).toEqual([]);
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
    expect(robots(`User-agent: *\nDisallow: /admin\n${map}`)).toEqual([]);
    expect(robots(`User-agent: GPTBot\nDisallow: /\n${map}`)).toEqual([]);
    expect(robots(`User-agent: *\nDisallow: /\n\nUser-agent: Googlebot\nAllow: /\n${map}`)[0]?.what).toBe(
      'It closes the site to bingbot.',
    );
    expect(sitemapFindings(at('<html>'), origin)[0]).toMatchObject({ check: 'sitemap', result: 'fail' });
  });
  it('finds a README with no install line and a listing that repeats a word more than 5 times', () => {
    expect(checks(readmeFindings(outside('README.md', '# Swap\nIt swaps.')))).toEqual(['readme_install']);
    expect(readmeFindings(outside('README.md', '# Swap\n```\nbrew install swap\n```'))).toEqual([]);
    const listing = (times: number) =>
      listingFindings({ description: 'terminal '.repeat(times) }, site, null);
    expect(listing(5)).toEqual([]);
    expect(listing(6)).toMatchObject([{ check: 'keyword_repeats', fix: 'listing_edit' }]);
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
    (run.result as { value: { findings: { check: string; what: string }[] } }).value.findings;
  const own = {
    check: 'site_identity',
    result: 'warn',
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
    expect(types.shown('auditor.check')).toContain('exactly one main heading');
  });
  it('reports what code found where the model gives nothing usable, and says that it is partial', async () => {
    types.answers(pages(good.replace('<h1>Swap</h1>', '')));
    types.world.script('auditor.check', { output: { nothing: true } });
    const run = await types.run('auditor', brief);
    expect(run.run).toMatchObject({ state: 'done', partial: true });
    expect(checks(found(run))).toEqual(['titles']);
  });
  it('has no finding on a clean surface', async () => {
    types.answers(pages(good));
    types.world.script('auditor.check', { output: { findings: [] } });
    expect(found(await types.run('auditor', brief))).toEqual([]);
  });
  it('makes one finding of a surface that cannot be reached', async () => {
    types.answers({ ...pages(good), 'browser.fetch': () => refused() });
    types.world.script('auditor.check', { output: { findings: [] } });
    const findings = found(await types.run('auditor', brief));
    expect(findings).toMatchObject([{ check: 'reachable', result: 'could_not_check' }]);
  });
});
