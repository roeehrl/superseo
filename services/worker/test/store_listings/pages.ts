/** The public pages of an app, cut down to the places that are read. The markup is that of the real pages. */
/** A page that says next to nothing is taken for one that its scripts make. */
const rest = `<footer>${'What else the store says about itself. '.repeat(30)}</footer>`;
const app = (more: object) =>
  JSON.stringify({
    '@context': 'https://schema.org',
    '@type': 'SoftwareApplication',
    name: 'Shape Pad',
    description: 'A plain editor',
    ...more,
  });

export const applePage = ({
  rating = 4.4 as number | null,
  description = 'A plain editor',
}: {
  rating?: number | null;
  description?: string;
} = {}) => {
  const artwork = { template: 'https://a.example/1/{w}x{h}{c}.{f}', width: 20, height: 10 };
  const shelves = {
    product_media_phone_: {
      items: [{ video: { videoUrl: 'https://a.example/v.m3u8', preview: artwork } }, { screenshot: artwork }],
    },
    mostRecentVersion: { items: [{ text: 'Faster' }] },
    other: null,
  };
  return `<!DOCTYPE html><html dir="ltr" lang="en-US"><head>
<script id=software-application type="application/ld+json">${app({
    description,
    ...(rating === null
      ? {}
      : { aggregateRating: { '@type': 'AggregateRating', ratingValue: rating, reviewCount: 51344 } }),
  })}</script></head><body><h1 class="svelte-1"><span>Shape Pad</span></h1>
<p class="subtitle svelte-1">Draw &amp; write</p>
<script type="application/json" id="serialized-server-data">${JSON.stringify({
    data: [{ intent: { storefront: 'us' }, data: { shelfMapping: shelves } }],
  })}</script>${rest}</body></html>`;
};

export const playPage = () => `<!doctype html><html lang="en" dir="ltr"><head>
<script type="application/ld+json" nonce="n">${app({
  description: 'Draw & write',
  image: 'https://p.example/icon',
  aggregateRating: { '@type': 'AggregateRating', ratingValue: '4.07', ratingCount: '708307' },
})}</script></head><body><h1><span itemprop="name">Shape Pad</span></h1>
<img src="https://p.example/icon=w240-h480" alt="Icon image" itemprop="image">
<img src="https://p.example/one=w526-h296" class="T75of" alt="Screenshot 1 of 2" itemprop="image">
<img src="https://p.example/two=w526-h296" class="T75of" alt="Screenshot 2 of 2" itemprop="image">
<div class="bARER" data-g-id="description">One<br>Two</div>
<h2>What's new</h2><div itemprop="description">Faster</div>${rest}</body></html>`;

export const chromePage = () => `<!doctype html><html lang="en"><head>
<meta name="description" content="Draw on a page"></head><body><h1 class="Pa2dE">Shape Pad</h1>
<div jsname="x" data-media-url="https://www.youtube.com/embed/x?rel=0" data-is-video="true" data-slide-index="0"></div>
<div jsname="x" data-media-url="https://c.example/one=s1280" data-is-video="false" data-slide-index="1"></div>
<div jsname="x" data-media-url="https://c.example/one=s1280" data-is-video="false" data-slide-index="1"></div>
<div jsname="ij8cu" class="JJ3H1e"><p>Draw on a page</p><p>With any pen</p></div>${rest}</body></html>`;
