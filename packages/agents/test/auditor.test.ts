import { describe, expect, it } from 'vitest';
import {
  answerRobotsFindings,
  answersFindings,
  crawlFindings,
  extractVisibleText,
  isIndexedState,
  listingFindings,
  normalizePageKey,
  pageFindings,
  readmeFindings,
  repositoryFindings,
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
    // Classic search audits check only Googlebot and Bingbot, never AI answer crawlers.
    expect(robots(`User-agent: OAI-SearchBot\nDisallow: /\n${map}`)).toMatchObject([{ result: 'pass' }]);
    expect(robots(`User-agent: PerplexityBot\nDisallow: /\n${map}`)).toMatchObject([{ result: 'pass' }]);
    expect(robots(`User-agent: Claude-SearchBot\nDisallow: /\n${map}`)).toMatchObject([{ result: 'pass' }]);
    expect(robots(`User-agent: *\nDisallow: /\n\nUser-agent: Googlebot\nAllow: /\n${map}`)[0]?.what).toBe(
      'It closes the site to bingbot.',
    );
    const ansRobots = answerRobotsFindings(
      at(
        `User-agent: OAI-SearchBot\nDisallow: /\nUser-agent: Google-Extended\nDisallow: /\nUser-agent: ChatGPT-User\nDisallow: /\n${map}`,
      ),
      origin,
    );
    expect(ansRobots).toHaveLength(9);
    expect(ansRobots.find((f) => f.template === 'robots:oai-searchbot')).toMatchObject({
      check: 'robots',
      result: 'fail',
      what: 'OAI-SearchBot is blocked in robots.txt.',
    });
    expect(ansRobots.find((f) => f.template === 'robots:chatgpt-user')).toMatchObject({
      check: 'robots',
      result: 'fail',
      what: 'ChatGPT-User is blocked in robots.txt.',
    });
    expect(ansRobots.find((f) => f.template === 'robots:google-extended')).toMatchObject({
      check: 'robots',
      result: 'not_applicable',
      what: expect.stringContaining('Gemini'),
    });
    expect(sitemapFindings(at('<html>'), origin)[0]).toMatchObject({ check: 'sitemap', result: 'fail' });
  });
  it('treats Submitted and indexed as indexed and checks visible reviews and external publishers', () => {
    expect(isIndexedState('Submitted and indexed')).toBe(true);
    expect(isIndexedState('Indexed, not submitted in sitemap')).toBe(true);
    expect(isIndexedState('Crawled - currently not indexed')).toBe(false);
    expect(crawlFindings([{ url: site, index_state: 'Submitted and indexed' }])).toMatchObject([
      { check: 'index_state', result: 'pass' },
    ]);

    const hiddenReview = `<script type="application/ld+json">${JSON.stringify({
      '@type': 'SoftwareApplication',
      aggregateRating: { '@type': 'AggregateRating', ratingValue: 4.8 },
      review: { '@type': 'Review', reviewBody: 'Works cleanly offline every day.' },
    })}</script><div style="display:none">Works cleanly offline every day.</div>`;
    expect(checks(pageFindings(at(good.replace('</head>', `${hiddenReview}</head>`))))).toEqual([
      'rating_honest',
    ]);

    const externalReview = `<script type="application/ld+json">${JSON.stringify({
      '@type': 'SoftwareApplication',
      aggregateRating: { '@type': 'AggregateRating', ratingValue: 4.8 },
      review: {
        '@type': 'Review',
        reviewBody: 'Works cleanly offline every day.',
        publisher: { '@type': 'Organization', name: 'App Store' },
      },
    })}</script><p>Works cleanly offline every day.</p>`;
    expect(
      pageFindings(at(good.replace('</head>', `${externalReview}</head>`))).find(
        (f) => f.check === 'rating_honest',
      ),
    ).toMatchObject({
      result: 'fail',
      what: expect.stringContaining('another site'),
    });

    const visibleReview = `<script type="application/ld+json">${JSON.stringify({
      '@type': 'SoftwareApplication',
      aggregateRating: { '@type': 'AggregateRating', ratingValue: 4.8 },
      review: { '@type': 'Review', reviewBody: 'Works cleanly offline every day.' },
    })}</script><p>Works cleanly offline every day.</p>`;
    expect(results(pageFindings(at(good.replace('</body>', `${visibleReview}</body>`))))).toMatchObject({
      rating_honest: 'pass',
    });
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
    expect(checks(readmeFindings(outside('README.md', '# Swap\nIt swaps.')))).toEqual([
      'readme_first_screen',
    ]);
    expect(
      readmeFindings(
        outside(
          'README.md',
          '# Swap\nA fast terminal pane switcher for developers.\n```\nbrew install swap\nswap --help\n```',
        ),
      ),
    ).toMatchObject([{ check: 'readme_first_screen', result: 'pass' }]);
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
  it('checks visible text, title, canonical, and JSON-LD for server_rendered, plus answers and oss checks', () => {
    expect(
      extractVisibleText('- generic [ref=e1]\n- link "Pricing" [url=https://swap.example/p]\nHello world'),
    ).toContain('Hello world');
    const sr = crawlFindings([
      {
        url: site,
        raw_visible_text: 'Short text',
        rendered_visible_text: 'Short text',
        raw_title: '',
        rendered_title: 'Swap',
        raw_canonical: '',
        rendered_canonical: site,
        raw_json_ld_count: 0,
        rendered_json_ld_count: 1,
      },
    ]);
    expect(sr[0]).toMatchObject({ check: 'server_rendered', result: 'fail' });
    expect(sr[0]?.what).toContain('title');
    expect(sr[0]?.what).toContain('canonical');
    expect(sr[0]?.what).toContain('structured data');

    const ans = answersFindings({
      address: site,
      docsNoScriptOk: true,
      docsMarkdownOk: true,
      llmsTxtText: '# docs',
      publicText: 'Free MIT macOS llms.txt',
      readme: outside('README.md', '# Swap\nFast terminal pane switcher.\nbrew install swap\nswap --help'),
      hasCli: true,
      hasMcpServer: false,
    });
    expect(ans.map((one) => one.check)).toEqual([
      'docs_no_script',
      'docs_markdown',
      'llms_txt',
      'readme_first_screen',
      'install_no_prompt',
      'cli_for_agents',
      'package_metadata',
      'changelog',
      'facts_in_text',
      'listed_registries',
      'listed_curated',
      'mcp_listed',
      'mcp_tools',
    ]);

    const oss = repositoryFindings({
      address: 'https://github.com/org/swap',
      readme: outside('README.md', '# Swap\nFast terminal switcher.\nbrew install swap\nswap --help'),
      changelog: '## 2026-12-01\n- Initial release',
      licence: 'MIT',
      manifestText: '{}',
      communityFiles: ['CONTRIBUTING.md', 'CODE_OF_CONDUCT.md', 'SECURITY.md'],
      metadata: {
        topics: ['cli', 'terminal', 'rust', 'macos', 'linux'],
        description: 'Swap',
        homepage: site,
      },
    });
    expect(oss.map((one) => one.check)).toContain('readme_first_screen');
    expect(oss.map((one) => one.check)).toContain('topics');
    expect(oss.map((one) => one.check)).toContain('licence');
    expect(oss.map((one) => one.check)).not.toContain('readme_install');
    expect(oss.find((one) => one.check === 'community_files')).toMatchObject({
      result: 'warn',
      what: expect.stringContaining('issue template'),
    });
    expect(oss.find((one) => one.check === 'install_paths')).toMatchObject({
      result: 'could_not_check',
    });

    // Tightened answers checks: line-40 cap, all-surface llms.txt linking, strict TOML parsing, limits, and metric matching.
    const lateInstall = `${Array.from({ length: 45 }, () => 'Intro line describing the tool.').join('\n')}\nbrew install swap\nswap --help`;
    expect(readmeFindings(outside('README.md', lateInstall))[0]).toMatchObject({
      check: 'readme_first_screen',
      result: 'fail',
      what: expect.stringContaining('how to install it'),
    });
    const strictAns = answersFindings({
      address: site,
      llmsTxtText: '# docs',
      readme: outside('README.md', '# Swap\nFast switcher.\nbrew install swap\nswap --help'),
      manifestText: '[package]\n# description = "commented out"\nname = "swap"\nversion = "1.0.0"\n',
      publicText: 'Free MIT macOS llms.txt',
      hasCli: true,
      hasMcpServer: false,
      trialSignals: [
        { metric: 'agents.completed', value: 1, total: 3 },
        { metric: 'click_rate', value: 0.4 },
      ],
    });
    expect(strictAns.find((one) => one.check === 'llms_txt')?.result).toBe('warn');
    expect(strictAns.find((one) => one.check === 'install_no_prompt')?.result).toBe('fail');
    expect(strictAns.find((one) => one.check === 'cli_for_agents')?.result).toBe('could_not_check');
    expect(strictAns.find((one) => one.check === 'package_metadata')).toMatchObject({
      result: 'fail',
      what: expect.stringContaining('description'),
    });
    expect(strictAns.find((one) => one.check === 'facts_in_text')).toMatchObject({
      result: 'warn',
      what: expect.stringContaining('limits'),
    });
  });

  it('runs per-crawler robots checks and derives docs_no_script_ok in answers site audits', async () => {
    types.answers(pages(good));
    types.world.script('auditor.check', { output: { findings: [] } });
    const run = await types.run('auditor', { source_id, engine: 'answers' });
    const robots = found(run).filter((one) => one.check === 'robots');
    expect(robots).toHaveLength(9);

    types.world.script('auditor.check', { output: { findings: [] } });
    const suppliedRun = await types.run('auditor', {
      source_id,
      engine: 'answers',
      registries_listed: true,
      pages: [
        {
          url: `${site}docs`,
          raw_text_length: 40,
          rendered_text_length: 800,
          content_text: 'Free MIT macOS. Limit: 100 items.',
        },
      ],
    });
    expect(found(suppliedRun).find((one) => one.check === 'docs_no_script')?.result).toBe('fail');
    expect(found(suppliedRun).find((one) => one.check === 'listed_registries')?.result).toBe('pass');
    expect(found(suppliedRun).filter((one) => one.check === 'robots')).toHaveLength(9);
  });

  it('matches vitals by dimensions.measure, reads manual_actions, enforces exact indexnow_key, and fails hreflang on empty crawled targets', async () => {
    const { indexNowFindings, manualActionFindings, vitalsFindings } = await import(
      '../src/types/auditor/checks.ts'
    );
    const origin = 'https://swap.example';
    const vitals = vitalsFindings(
      [
        { metric: 'site.speed_field', value: 3100, dimensions: { measure: 'lcp' } },
        { metric: 'site.speed_lab', value: '250', dimensions: { measure: 'tbt' } },
      ],
      origin,
    );
    expect(vitals.find((f) => f.check === 'vitals_field')?.result).toBe('fail');
    expect(vitals.find((f) => f.check === 'vitals_lab')?.result).toBe('fail');
    expect(
      vitalsFindings(
        [{ metric: 'site.speed_field', value: 123, dimensions: { measure: 'unknown' } }],
        origin,
      )[0]?.result,
    ).toBe('could_not_check');

    expect(
      manualActionFindings([], origin, { manual_actions: ['Pure spam'], security_issues: [] })[0],
    ).toMatchObject({ check: 'manual_action', result: 'fail', severity: 'serious', fix: 'person' });
    expect(manualActionFindings([], origin, { manual_actions: [], security_issues: [] })[0]).toMatchObject({
      check: 'manual_action',
      result: 'pass',
    });

    const key = 'abc12345key';
    expect(
      indexNowFindings(at(`<html><body>${key}</body></html>`, `${origin}/${key}.txt`), origin, key)[0]
        ?.result,
    ).toBe('warn');
    expect(indexNowFindings(at(` ${key}\n`, `${origin}/${key}.txt`), origin, key)[0]?.result).toBe('pass');

    const hreflangRes = crawlFindings([
      {
        url: `${origin}/en`,
        hreflangs: [
          { lang: 'en', url: `${origin}/en` },
          { lang: 'de', url: `${origin}/de` },
        ],
      },
      { url: `${origin}/de`, hreflangs: [] },
      {
        url: `${origin}/fr`,
        hreflangs: [
          { lang: 'fr', url: `${origin}/fr` },
          { lang: 'es', url: `${origin}/es` },
        ],
      },
    ]);
    expect(hreflangRes.find((f) => f.evidence.address === `${origin}/en`)?.result).toBe('fail');
    expect(hreflangRes.find((f) => f.evidence.address === `${origin}/fr`)?.result).toBe('could_not_check');

    // Supplied pages in search audits still run pageFindings, robots, sitemap, indexnow_key, and site_identity.
    const keyFile = 'swapkey12345';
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
        if (url.endsWith('sitemap.xml')) {
          return ok(
            { status: 200 },
            { outside: [outside(url, `<urlset><url><loc>${site}</loc></url></urlset>`)] },
          );
        }
        if (url.endsWith(`${keyFile}.txt`)) {
          return ok({ status: 200 }, { outside: [outside(url, keyFile)] });
        }
        return ok(
          { status: 200 },
          {
            outside: [
              outside(
                url,
                good.replace(
                  '</head>',
                  '<meta name="robots" content="noindex"><script type="application/ld+json">{"@type":"Organization"}</script></head>',
                ),
              ),
            ],
          },
        );
      },
    });
    types.world.script('auditor.check', { output: { findings: [] } });
    const searchSupplied = found(
      await types.run('auditor', {
        source_id,
        engine: 'search',
        indexnow_key: keyFile,
        pages: [{ url: site, is_home: true, title: 'Swap' }],
        manual_actions: { manual_actions: ['Thin content'], security_issues: [] },
      }),
    );
    expect(searchSupplied.find((f) => f.check === 'robots')?.result).toBe('pass');
    expect(searchSupplied.find((f) => f.check === 'sitemap')?.result).toBe('pass');
    expect(searchSupplied.find((f) => f.check === 'indexnow_key')?.result).toBe('pass');
    expect(searchSupplied.find((f) => f.check === 'site_identity')?.result).toBe('pass');
    expect(searchSupplied.find((f) => f.check === 'indexable')?.result).toBe('fail');
    expect(searchSupplied.find((f) => f.check === 'manual_action')?.result).toBe('fail');
  });

  it('validates tightened OSS checks for social_preview, release_cadence, install_paths, changelog, and first_issues', () => {
    const ossBad = repositoryFindings({
      address: 'https://github.com/org/swap',
      readme: outside('README.md', '# Swap\nFast terminal switcher.\nbrew install swap\nswap --help'),
      changelog: 'Updated on 2026-12-01 with fixes',
      licence: 'MIT',
      manifestText: '{}',
      communityFiles: [
        'CONTRIBUTING.md',
        'CODE_OF_CONDUCT.md',
        'SECURITY.md',
        '.github/ISSUE_TEMPLATE/bug.yml',
      ],
      metadata: {
        topics: ['cli', 'terminal', 'rust', 'macos', 'linux'],
        description: 'Swap',
        homepage: site,
        has_social_preview: true,
        social_preview_width: 800,
        social_preview_height: 400,
        social_preview_bytes: 1_500_000,
        last_release_tag: '',
        last_release_notes: '',
        release_dates: ['2026-12-20T00:00:00Z', '2026-12-06T00:00:00Z'],
        supported_systems: ['macOS', 'Linux', 'Windows'],
        tested_install_systems: ['macOS', 'Linux'],
        good_first_issue_details: [{ updated_at: '2026-01-01T00:00:00Z', is_small: true }],
        today: '2026-12-28',
      },
    });
    expect(ossBad.find((f) => f.check === 'social_preview')?.result).toBe('warn');
    expect(ossBad.find((f) => f.check === 'release_cadence')).toMatchObject({
      result: 'warn',
      fix: 'person',
    });
    expect(ossBad.find((f) => f.check === 'install_paths')).toMatchObject({
      result: 'fail',
      what: expect.stringContaining('Windows'),
    });
    expect(ossBad.find((f) => f.check === 'changelog')?.result).toBe('warn');
    expect(ossBad.find((f) => f.check === 'first_issues')?.result).toBe('warn');

    const ossGood = repositoryFindings({
      address: 'https://github.com/org/swap',
      readme: outside('README.md', '# Swap\nFast terminal switcher.\nbrew install swap\nswap --help'),
      changelog: '## [1.2.0] - 2026-12-20\n- Added stuff',
      licence: 'MIT',
      manifestText: '{}',
      communityFiles: [
        'CONTRIBUTING.md',
        'CODE_OF_CONDUCT.md',
        'SECURITY.md',
        '.github/ISSUE_TEMPLATE/bug.yml',
      ],
      metadata: {
        topics: ['cli', 'terminal', 'rust', 'macos', 'linux'],
        description: 'Swap',
        homepage: site,
        has_social_preview: true,
        social_preview_width: 1280,
        social_preview_height: 640,
        social_preview_bytes: 500_000,
        last_release_tag: 'v1.2.0',
        last_release_notes: 'Notes',
        release_dates: ['2026-12-20T00:00:00Z', '2026-12-06T00:00:00Z'],
        supported_systems: ['macOS', 'Linux'],
        tested_install_systems: ['macOS', 'Linux'],
        good_first_issue_details: [{ updated_at: '2026-12-20T00:00:00Z', is_small: true }],
        today: '2026-12-28',
      },
    });
    expect(ossGood.find((f) => f.check === 'social_preview')?.result).toBe('pass');
    expect(ossGood.find((f) => f.check === 'release_cadence')).toMatchObject({
      result: 'pass',
      what: expect.stringContaining('14 days'),
    });
    expect(ossGood.find((f) => f.check === 'install_paths')?.result).toBe('pass');
    expect(ossGood.find((f) => f.check === 'changelog')?.result).toBe('pass');
    expect(ossGood.find((f) => f.check === 'first_issues')?.result).toBe('pass');
  });
});
