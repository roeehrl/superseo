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

/** The paragraph of the description and its list, the sizes of the pictures and the class names of the real page. */
export const setappPage = () => `<!DOCTYPE html><html lang="en"><head>
<style>.app-info_description__HL4yh{margin:0}.text-description_description__oHY2Y{max-width:640px}</style></head><body>
<h1 class="heading_h1__X_69k m-0">Shape Pad</h1><p class="font-size-4 app-info_description__HL4yh">Draw anywhere</p>
<img alt="" class="screenshots-section_image__rLzOr" srcSet="https://s.example/x.png 1x" src="https://s.example/cdn-cgi/image/width=1200,quality=75,format=auto/app/7/one.png"/>
<p class="font-size-4 text-description_description__oHY2Y">A plain editor.
Draw &amp; write</p><ul class="stack__a"><li class="b"><svg viewBox="0 0 16 16"><path d="M1"></path></svg><p class="c">With a pen</p></li><li class="b"><p class="c">With a finger</p></li></ul>
<p class="font-size-4 feature-item_itemDescription__z4Y0x">Something else</p>
<script type="application/ld+json">${app({ image: 'https://s.example/icon.png' })}</script>${rest}</body></html>`;

/** What the public API of Firefox Add-ons answers for one add-on. */
export const firefoxAnswer = (more: object = {}) =>
  JSON.stringify({
    id: 607,
    slug: 'shape-pad',
    default_locale: 'en-US',
    name: { 'en-US': 'Shape Pad', de: 'Formblock' },
    summary: { 'en-US': 'Draw on a page' },
    description: { 'en-US': 'A <strong>plain</strong> editor.\n<ul><li>Pens</li><li>Colors</li></ul>' },
    icons: { 32: 'https://f.example/i-32.png?modified=1', 128: 'https://f.example/i-128.png?modified=1' },
    previews: [{ id: 1, image_url: 'https://f.example/1.png?modified=1', image_size: [1011, 758] }],
    ...more,
  });

/** The trees of the pages that their scripts make, as a session of the platform shows them. */
export const edgeTree = (description = 'Draw on a page - With any pen') =>
  `document "Shape Pad - Microsoft Edge Addons"
  banner
    To install add-ons, you'll need the new Microsoft Edge.
  main
    heading 1 "Shape Pad"
    Extension
    link e9 "Codonic, developer" -> https://codonic.example/
    image "Rated 4.5 out of 5 stars by 186 users."
    button e11 "Get" disabled
    tabpanel "Product image 1"
      image "Product image"
    group "Description"
      heading 2 "Description"
      ${description}
      link e15 "Show more about Shape Pad" -> https://microsoftedge.microsoft.com/addons/detail/x#
    group "Privacy"
      heading 2 "Privacy"
      link e16 "privacy policy" -> https://codonic.example/privacy`;
export const microsoftTree =
  () => `document "Shape Pad - Free download and install on Windows | Microsoft Store"
  main
    heading 1 "Shape Pad"
    link e11 "Codonic" -> https://apps.microsoft.com/search/publisher?name=Codonic
    Rated 4.2 out of 5.
    35.1K ratings
    link e12 "Photo & video" -> https://apps.microsoft.com/collections/computed/apps/topfree/photo
    Uses AI features
    A plain editor for shapes
    button e13 "Copy link"
    button e14 "Parental Control Info"
    Diverse Content: Discretion Advised
    heading 3 "Loaded next group of collections"
    button e17 "Copy link"`;
export const kvrTree = () => `document "Shape Pad by Codonic"
  navigation
    link e1 "News" -> https://www.kvraudio.com/news
  main
    heading 1 "Shape Pad"
    link e2 "Codonic" -> https://www.kvraudio.com/developer/codonic
    Effect Plugin
    Shape Pad draws the curve of a filter with a pen, and has presets for each kind of instrument and voice.
    heading 2 "Reviews"`;
