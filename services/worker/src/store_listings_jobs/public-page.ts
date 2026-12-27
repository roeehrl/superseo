/**
 * What the public page of an app says to anybody. Chapter 11 section 4.3: the listing of a store with no connection,
 * and the rating that Apple shows in each territory.
 *
 * The three stores describe an app in the same structured data. What is not in it stands at a place of the page that
 * is named here for each store. A page where the name or the description is missing is not the page that is known, and
 * is no reading: an empty field would look like a change that somebody made.
 */
import { listingAddress } from '@superseo/api/sources';
import { z } from 'zod';
import { UnreadableError } from '../collecting/index.ts';
import { plain } from '../site_jobs/markup.ts';
import type { Listing, Store } from './source.ts';

export interface Media {
  readonly url: string;
  readonly width?: number;
  readonly height?: number;
}
/** `store_listings.fields`: a text, or a list of pictures and videos. */
export type Fields = Readonly<Record<string, string | readonly Media[]>>;

export interface PublicPage {
  readonly locale: string;
  readonly fields: Fields;
}

/** The page of one country in English, which is what a store falls back to by itself. */
export function publicAddress(
  { store, item_id }: Pick<Listing, 'store' | 'item_id'>,
  country: string,
): string {
  const address = listingAddress(store, item_id, store === 'chrome_web_store' ? null : country);
  if (address === null) throw new Error(`${store} has no public page`);
  if (store === 'app_store') return address;
  const url = new URL(address);
  url.searchParams.set('hl', 'en');
  return url.href;
}

/** Text with a line where the page has one. */
const textOf = (markup: string): string =>
  markup
    .replaceAll(/<br[^<>]{0,20}>|<\/p>/gi, '\n')
    .split('\n')
    .map((line) => plain(line.replaceAll(/<[^<>]*>/g, '')))
    .join('\n')
    .replaceAll(/\n{3,}/g, '\n\n')
    .trim();

/** What stands between two marks. Null: the first one is not on the page. */
function between(markup: string, from: string, to: string): string | null {
  const at = markup.indexOf(from);
  if (at === -1) return null;
  const begins = at + from.length;
  const ends = markup.indexOf(to, begins);
  return ends === -1 ? null : markup.slice(begins, ends);
}
/** The text of the element whose opening tag has these words. */
function element(markup: string, words: string, closes: string): string | null {
  const inner = between(markup, words, closes);
  return inner === null ? null : textOf(inner.slice(inner.indexOf('>') + 1));
}

const appSchema = z.object({
  '@type': z.literal('SoftwareApplication'),
  name: z.string().min(1),
  description: z.string().nullish(),
  image: z.string().nullish(),
  aggregateRating: z
    .object({
      ratingValue: z.coerce.number(),
      ratingCount: z.coerce.number().optional(),
      reviewCount: z.coerce.number().optional(),
    })
    .nullish(),
});
type App = z.infer<typeof appSchema>;

function jsonIn(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

function appOf(markup: string): App | null {
  for (const part of markup.split(/<script[^<>]*application\/ld\+json[^<>]*>/i).slice(1)) {
    const read = appSchema.safeParse(jsonIn(part.slice(0, part.search(/<\/script/i))));
    if (read.success) return read.data;
  }
  return null;
}

const languageOf = (markup: string): string => /<html[^<>]*\slang="([^"<>]+)"/i.exec(markup)?.[1] ?? 'en';
/** Google writes the size that the page wants behind the address of a picture. */
const whole = (url: string): string => plain(url).replace(/=[a-z0-9-]+$/i, '');
const once = (all: readonly Media[]): Media[] => [...new Map(all.map((one) => [one.url, one])).values()];

/** The fields that are there. An empty one is left out, so that a store that hides it says nothing about it. */
const filled = (fields: Readonly<Record<string, string | readonly Media[] | null | undefined>>): Fields =>
  Object.fromEntries(
    Object.entries(fields).flatMap(([field, value]) =>
      value == null || value.length === 0 ? [] : [[field, value] as const],
    ),
  );

const artworkSchema = z.object({ template: z.string(), width: z.int(), height: z.int() });
const shelfSchema = z.object({
  data: z.array(
    z.object({
      data: z.object({
        shelfMapping: z.record(
          z.string(),
          z.object({ items: z.array(z.record(z.string(), z.unknown())).nullish() }).nullable(),
        ),
      }),
    }),
  ),
});
const pictureOf = ({ template, width, height }: z.infer<typeof artworkSchema>): Media => ({
  url: template.replace('{w}x{h}{c}.{f}', `${width}x${height}bb.jpg`),
  width,
  height,
});

/** The pictures and the notes of the version stand in the data that Apple's own script reads. */
function shelvesOf(markup: string) {
  const text = between(markup, 'id="serialized-server-data">', '</script');
  const read = shelfSchema.safeParse(text === null ? null : jsonIn(text));
  const shelves = Object.entries(read.data?.data[0]?.data.shelfMapping ?? {});
  const media = shelves
    .filter(([name]) => name.startsWith('product_media_'))
    .flatMap(([, shelf]) => shelf?.items ?? []);
  const notes = shelves.find(([name]) => name === 'mostRecentVersion')?.[1]?.items?.[0]?.text;
  const video = z.object({ videoUrl: z.string(), preview: artworkSchema.optional() });
  return {
    screenshots: media.flatMap(({ screenshot }) => {
      const picture = artworkSchema.safeParse(screenshot);
      return picture.success ? [pictureOf(picture.data)] : [];
    }),
    previews: media.flatMap((item) => {
      const read = video.safeParse(item.video);
      return read.success ? [{ url: read.data.videoUrl }] : [];
    }),
    whats_new: typeof notes === 'string' ? notes : null,
  };
}

const readers: Readonly<Record<Store, (markup: string) => Fields | null>> = {
  app_store(markup) {
    const app = appOf(markup);
    if (app === null) return null;
    return filled({
      name: app.name,
      subtitle: element(markup, '<p class="subtitle', '</p>'),
      description: app.description,
      ...shelvesOf(markup),
    });
  },
  google_play(markup) {
    const app = appOf(markup);
    if (app === null) return null;
    const pictures = [...markup.matchAll(/<img\s[^<>]*>/g)].flatMap(([tag]) =>
      tag.includes('alt="Screenshot ') ? [{ url: whole(/\ssrc="([^"]+)"/.exec(tag)?.[1] ?? '') }] : [],
    );
    const news = markup.lastIndexOf('<div itemprop="description">');
    return filled({
      name: app.name,
      short_description: app.description,
      full_description: element(markup, 'data-g-id="description"', '</div>'),
      whats_new: news === -1 ? null : element(markup.slice(news), '<div itemprop="description"', '</div>'),
      icon: app.image == null ? null : [{ url: whole(app.image) }],
      screenshots: once(pictures.filter(({ url }) => url !== '')),
    });
  },
  chrome_web_store(markup) {
    const name = element(markup, '<h1', '</h1>');
    if (!name) return null;
    const summary = /<meta\s+name="description"\s+content="([^"]*)"/.exec(markup)?.[1];
    const slides = [...markup.matchAll(/<div\s[^<>]*\sdata-media-url="([^"]+)"[^<>]*>/g)].map(
      ([tag, url = '']) => ({
        isVideo: tag.includes('data-is-video="true"'),
        url: tag.includes('data-is-video="true"') ? plain(url) : whole(url),
      }),
    );
    const icon = /<meta\s+property="og:image"\s+content="([^"]*)"/.exec(markup)?.[1];
    return filled({
      name,
      summary: summary === undefined ? null : plain(summary),
      description: element(markup, 'jsname="ij8cu"', '</div>'),
      icon: icon === undefined ? null : [{ url: whole(icon) }],
      screenshots: once(slides.filter(({ isVideo }) => !isVideo).map(({ url }) => ({ url }))),
      previews: once(slides.filter(({ isVideo }) => isVideo).map(({ url }) => ({ url }))),
    });
  },
};
/** Without this field a page is not that of an app. */
const needed: Readonly<Record<Store, string>> = {
  app_store: 'description',
  google_play: 'full_description',
  chrome_web_store: 'description',
};

export function readPublicPage(store: Store, markup: string): PublicPage {
  const fields = readers[store](markup);
  if (fields === null) throw new UnreadableError('The page of the store does not describe an app');
  if (fields[needed[store]] === undefined)
    throw new UnreadableError(`The page of the store shows no ${needed[store].replaceAll('_', ' ')}`);
  return { locale: languageOf(markup), fields };
}

/** The stars that the page shows. Null: nobody rated the app there, and that is no zero. */
export function readRating(markup: string): number | null {
  const app = appOf(markup);
  if (app === null) throw new UnreadableError('The page of the store does not describe an app');
  const { ratingValue, ratingCount, reviewCount } = app.aggregateRating ?? { ratingValue: 0 };
  if ((ratingCount ?? reviewCount ?? 1) === 0 || ratingValue <= 0) return null;
  if (ratingValue > 5) throw new UnreadableError(`${ratingValue} is no rating of five stars`);
  return ratingValue;
}
