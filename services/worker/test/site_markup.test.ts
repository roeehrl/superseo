/** What the crawl reads out of the first HTML, the sitemaps and the addresses. Chapter 09 sections 4 and 5.1. */
import { describe, expect, test } from 'vitest';
import { kindOf, oneOfEach, pageAddress, samePage, siteOf, templateOf } from '../src/site_jobs/address.ts';
import { readMarkup } from '../src/site_jobs/markup.ts';
import { readSitemap, sitemapsIn } from '../src/site_jobs/sitemap.ts';
import { html, words } from './site/pages.ts';

const url = 'https://shop.example/guides/one';

describe('the markup of a page', () => {
  test('gives what the checks ask for', () => {
    const page = readMarkup(
      html(
        'Round &amp; corners',
        `${words('Text')}<a href="two?utm_source=x#top" rel="nofollow ugc">The <b>second</b></a>
         <a href="/logo"><img src="x.png" alt="Our logo"></a><a href="mailto:a@shop.example">Mail</a>
         <svg><title>A drawing</title></svg><div itemscope itemtype="https://schema.org/Product"></div>`,
        {
          lang: 'de-DE',
          head: `<!-- <title>Not this</title> <link rel="canonical" href="/no"> -->
            <meta name=description content='What it "is"'><META NAME="robots" CONTENT="NoIndex, follow">
            <link href="/guides/one" rel=canonical><link rel="alternate" hreflang="fr" href="/fr/guides/one">
            <script type="application/ld+json">{"@graph":[{"@type":["Article","HowTo"],"author":{"@type":"Person"}}]}</script>
            <script type="application/ld+json">{"@type": </script>
            <script>document.write('<title>Script</title><a href="/no">no</a>')</script>`,
        },
      ),
      url,
    );
    expect(page).toMatchObject({
      title: 'Round & corners',
      titles: 1,
      description: 'What it "is"',
      headings: ['Round & corners'],
      canonicals: [url],
      language: 'de-DE',
      hreflang: [{ language: 'fr', url: 'https://shop.example/fr/guides/one' }],
      robots: [{ crawler: 'robots', says: 'noindex, follow' }],
      is_noindex: true,
      needs_scripts: false,
    });
    expect(page.structured_data).toMatchObject([
      { form: 'json_ld', types: ['Article', 'HowTo', 'Person'], is_valid: true },
      { form: 'json_ld', types: [], is_valid: false },
      { form: 'microdata', types: ['Product'], text: null },
    ]);
    expect(page.links).toEqual([
      { url: 'https://shop.example/', text: 'Home', nofollow: false },
      { url: 'https://shop.example/pricing', text: 'Pricing', nofollow: false },
      { url: 'https://shop.example/guides/two', text: 'The second', nofollow: true },
      { url: 'https://shop.example/logo', text: 'Our logo', nofollow: false },
    ]);
  });

  test('has the same hash when a date, a menu or the footer changed, and another when the text did', () => {
    const of = (body: string) => readMarkup(html('A', body), url).content_hash;
    const first = of(`${words('Text')}<p>Updated on January 3, 2027</p><time>3 days ago</time>`);
    expect(of(`${words('Text')}<p>Updated on January 9, 2027</p><time>today</time>`)).toBe(first);
    const footer = html('A', `${words('Text')}<p>Updated on 2027-01-09</p>`);
    expect(readMarkup(footer.replace('Made in', 'All of'), url).content_hash).toBe(
      readMarkup(footer, url).content_hash,
    );
    expect(of(`${words('Other')}<p>Updated on January 3, 2027</p>`)).not.toBe(first);
  });

  test('of a page that scripts make says so', () => {
    expect(readMarkup('<html><body><div id="root"></div><script src="/a.js"></script>', url)).toMatchObject({
      needs_scripts: true,
      title: null,
      canonicals: [],
    });
  });

  test.each([
    ['open tags', '<a '.repeat(300_000)],
    ['open quotes', `<a href="${'<b x="'.repeat(200_000)}`],
    ['open comments', '<!--'.repeat(300_000)],
    ['open scripts', '<script>'.repeat(200_000)],
    ['open links', '<a href=x>'.repeat(100_000)],
    ['spaces', `<title${' '.repeat(1_000_000)}`],
  ])('is read in time, whatever stands there: %s', (_name, text) => {
    const from = performance.now();
    readMarkup(text, url);
    expect(performance.now() - from).toBeLessThan(5_000);
  });
});

describe('a sitemap', () => {
  test('is a list, an index or plain lines', () => {
    expect(
      readSitemap(
        `<urlset><url><loc> https://a.example/?a=1&amp;b=2 </loc><lastmod>2027-01-03</lastmod></url>
         <url><loc><![CDATA[https://a.example/two]]></loc><lastmod>yesterday</lastmod></url><url></url></urlset>`,
      ),
    ).toEqual({
      sitemaps: [],
      pages: [
        { url: 'https://a.example/?a=1&b=2', lastmod: '2027-01-03T00:00:00.000Z' },
        { url: 'https://a.example/two', lastmod: null },
      ],
      error: null,
    });
    expect(
      readSitemap('<sitemapindex><sitemap><loc>https://a.example/1.xml</loc></sitemap></sitemapindex>'),
    ).toEqual({ sitemaps: ['https://a.example/1.xml'], pages: [], error: null });
    expect(readSitemap('https://a.example/x\nhttps://a.example/y\n').pages).toHaveLength(2);
    expect(readSitemap('<html>Not found</html>').error).toBe('It is no sitemap');
    expect(sitemapsIn('User-agent: *\nSitemap: https://a.example/s.xml\nsitemap:none')).toEqual([
      'https://a.example/s.xml',
    ]);
  });
});

describe('an address', () => {
  test('is kept as it is served, without what counts the visit', () => {
    expect(pageAddress('/a/?utm_source=x&page=2#top', url)).toBe('https://shop.example/a/?page=2');
    expect(pageAddress('javascript:void(0)', url)).toBeNull();
    expect(samePage('https://www.shop.example/a/')).toBe(samePage('https://shop.example/a/index.html'));
  });

  test('has a kind and a template', () => {
    const site = siteOf('https://shop.example/home', 'https://www.shop.example/home');
    expect(site).toEqual({ hosts: ['shop.example', 'www.shop.example'], folder: '/' });
    expect(siteOf('https://big.example/pad/', 'https://big.example/pad/').folder).toBe('/pad');
    const kinds = {
      '/': 'home',
      '/de': 'home',
      '/pricing': 'product',
      '/blog/pad-vs-cup': 'comparison',
      '/en/blog/one': 'guide',
      '/docs/start': 'docs',
      '/tools/ruler': 'tool',
      '/glossary/pad': 'glossary',
      '/imprint': 'other',
    };
    for (const [path, kind] of Object.entries(kinds)) {
      expect([path, kindOf(`https://shop.example${path}`, site)]).toEqual([path, kind]);
    }
    const page = (path: string, page_set_id: string | null = null) => {
      const address = `https://shop.example${path}`;
      return { url: address, kind: kindOf(address, site), page_set_id };
    };
    expect(templateOf(page('/en/blog/one'))).toBe('guide /blog/*');
    expect(templateOf(page('/x', 'set-1'))).toBe('set set-1');
    const pages = [page('/imprint'), page('/blog/a'), page('/blog/b'), page('/')];
    expect(oneOfEach(pages, 2).map((one) => one.page.url)).toEqual([
      'https://shop.example/',
      'https://shop.example/blog/a',
    ]);
  });
});
