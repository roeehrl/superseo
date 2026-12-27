/**
 * The feed of a site without an API, in RSS or Atom. Chapter 13 section 4.1: "feeds where they exist, and otherwise
 * public pages". The place's own page names its feed, which is looked for once in a week. The feed holds the newest
 * threads of the whole place, so code keeps those with every word of the query.
 */
import { textOfPage } from '@superseo/api/domain/browser/page-text';
import type { FoundConversation } from '@superseo/api/listening';
import type { JobContext } from '../context.ts';
import type { Later } from '../define.ts';
import { isLater, readPage } from '../reading/index.ts';
import { hour, minute, type PartOfCursor, type Poll } from './polls.ts';
import { holdsAll, wordsOf } from './words.ts';

const day = 24 * hour;
const lookedForEvery = 7 * day;
/** A feed may show a thread some minutes after it was written, or later where the site keeps a copy of it. */
const overlapMs = 60 * minute;

const attribute = (tag: string, name: string): string | null => {
  const found = new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i').exec(tag);
  return found === null ? null : (found[1] ?? found[2] ?? found[3] ?? '').trim();
};
const inUrl = (text: string): string => text.trim().replaceAll('&amp;', '&');

/** The address of the feed that a page names. That of the comments alone comes last. */
export function feedOf(markup: string, url: string): string | null {
  const feeds = [...markup.matchAll(/<link\b[^>]*>/gi)].flatMap(([tag]) => {
    if (!/\balternate\b/i.test(attribute(tag, 'rel') ?? '')) return [];
    if (!/^application\/(?:rss|atom)\+xml\b/i.test(attribute(tag, 'type') ?? '')) return [];
    const href = URL.parse(inUrl(attribute(tag, 'href') ?? ''), url)?.href;
    if (href === undefined) return [];
    return [{ href, isOfComments: /\bcomments?\b/i.test(`${attribute(tag, 'title') ?? ''} ${href}`) }];
  });
  return (feeds.find(({ isOfComments }) => !isOfComments) ?? feeds[0])?.href ?? null;
}

/** The content of the first element with one of these names, without its CDATA. */
function partOf(item: string, ...names: readonly string[]): string | null {
  for (const name of names) {
    const found = new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}\\s*>`, 'i').exec(item)?.[1];
    if (found !== undefined) return found;
  }
  return null;
}
/** What a reader sees. The markup of an item is written as text, or stands in CDATA, so it is taken off twice. */
const seen = (content: string | null): string => {
  if (content === null) return '';
  const isRaw = /<!\[CDATA\[/.test(content);
  const plain = content.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1');
  return textOfPage(isRaw ? plain : textOfPage(plain));
};

/** Null: this is no feed. */
export function readItems(xml: string, url: string): FoundConversation[] | null {
  if (!/<(?:rss|feed|rdf:RDF)\b/i.test(xml.slice(0, 2_000))) return null;
  return [...xml.matchAll(/<(item|entry)\b[^>]*>([\s\S]*?)<\/\1\s*>/gi)].flatMap(([, , item = '']) => {
    const links = [...item.matchAll(/<link\b[^>]*>/gi)].map(([tag]) => tag);
    const own = links.find((tag) => /^(?:alternate)?$/i.test(attribute(tag, 'rel') ?? ''));
    const address = (own === undefined ? null : attribute(own, 'href')) ?? seen(partOf(item, 'link', 'guid'));
    const at = URL.parse(inUrl(address), url);
    if (at === null || !/^https?:$/.test(at.protocol) || address === '') return [];
    const time = Date.parse(seen(partOf(item, 'pubDate', 'published', 'dc:date', 'updated')));
    const by = partOf(item, 'dc:creator', 'author');
    const author = seen(by === null ? null : (partOf(by, 'name') ?? by));
    return [
      {
        url: at.href,
        title: seen(partOf(item, 'title')),
        text: seen(partOf(item, 'content:encoded', 'content', 'description', 'summary')),
        author: author === '' ? [] : [author],
        posted_at: Number.isNaN(time) ? null : new Date(time),
        language: null,
        is_closed: false,
      },
    ];
  });
}

export interface ReadFeed {
  /** Null: the place has no feed, or it cannot be read now, and is searched on the open web. */
  readonly found: readonly FoundConversation[] | null;
  readonly feed: PartOfCursor['feed'];
}

export async function readFeed(
  ctx: JobContext,
  { org_id, query, part }: Poll,
  home: string,
): Promise<ReadFeed | Later> {
  const now = ctx.clock.now();
  const known =
    part.feed !== null && now.getTime() - Date.parse(part.feed.looked_at) < lookedForEvery ? part.feed : null;
  let feed = known;
  if (feed === null) {
    const page = await readPage(ctx, { org_id, url: home });
    if (isLater(page)) return page;
    const url = page.ok && page.markup !== null ? feedOf(page.markup, page.url) : null;
    feed = { url, looked_at: now.toISOString() };
  }
  if (feed.url === null) return { found: null, feed };
  const read = await readPage(ctx, { org_id, url: feed.url });
  if (isLater(read)) return read;
  const items = read.ok && read.markup !== null ? readItems(read.markup, read.url) : null;
  if (items === null) {
    ctx.log.info({ listening_query_id: query.id, url: feed.url }, 'The feed of a place could not be read');
    // The search stands in for it, and tomorrow the place is asked again which feed it has.
    const looked_at = new Date(now.getTime() - lookedForEvery + day).toISOString();
    return { found: null, feed: { url: null, looked_at } };
  }
  const words = wordsOf(query.text);
  const from = part.since === null ? null : Date.parse(part.since) - overlapMs;
  return {
    found: items.filter(
      ({ title, text, posted_at }) =>
        holdsAll(`${title}\n${text}`, words) &&
        (from === null || posted_at === null || posted_at.getTime() >= from),
    ),
    feed,
  };
}
