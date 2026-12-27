/**
 * The posts that a public page shows, each with its author, its words and its day, for places that have no API to
 * ask. Chapter 13 section 4.3. A page says them in one of four ways: in its structured data, in the marks of
 * schema.org, in Reddit's own elements, or in the classes that forums and comment boxes use. A page that a browser
 * opened is a tree of what a reader is told, where a link to a member stands over the words of that member. All of it
 * is text from outside.
 */
import { createHash } from 'node:crypto';
import { textOfPage } from '@superseo/api/domain/browser/page-text';
import { type DefaultTreeAdapterMap, parse, serialize } from 'parse5';
import { z } from 'zod';
import type { ReadPage } from '../reading/page.ts';
import type { Author, Post } from './networks.ts';

type Node = DefaultTreeAdapterMap['node'];
type Element = DefaultTreeAdapterMap['element'];

const postsMost = 500;
const textMost = 8_000;

const isElement = (node: Node): node is Element => 'tagName' in node;
const inside = (node: Node): readonly Node[] => ('childNodes' in node ? node.childNodes : []);
const attribute = (element: Element, name: string): string | null =>
  element.attrs.find((one) => one.name === name)?.value ?? null;
function* elementsOf(node: Node): Generator<Element> {
  for (const child of inside(node)) {
    if (!isElement(child)) continue;
    yield child;
    yield* elementsOf(child);
  }
}
const first = (node: Node, wanted: (element: Element) => boolean): Element | null => {
  for (const element of elementsOf(node)) if (wanted(element)) return element;
  return null;
};
const classesOf = (element: Element): string => (attribute(element, 'class') ?? '').toLowerCase();
const wordsOf = (element: Element): string => textOfPage(serialize(element)).slice(0, textMost);

const momentOf = (value: string | null | undefined): string | null => {
  const at = Date.parse(value ?? '');
  return Number.isNaN(at) ? null : new Date(at).toISOString();
};
const lastPart = (url: string): string | null =>
  decodeURIComponent(
    URL.parse(url, 'https://x.example')?.pathname.replace(/\/+$/, '').split('/').at(-1) ?? '',
  ) || null;
function authorFrom(name: string | null, url: string | null): Author | null {
  const names = [name?.trim() || null, url === null ? null : lastPart(url)].flatMap((one) => one ?? []);
  const [handle] = names;
  return handle === undefined ? null : { handle, names };
}

interface Found {
  readonly ref: string | null;
  readonly url: string | null;
  readonly author: Author | null;
  readonly text: string;
  readonly title?: string | null;
  readonly posted_at: string | null;
  readonly in_reply_to: string | null;
  readonly links?: readonly string[];
  readonly is_bot?: boolean;
}

/** What tells one post from another on every reading: its own name on the page, and else who said what. */
const refOf = ({ ref, url, author, text }: Found): string =>
  ref ??
  url ??
  `said-${createHash('sha256')
    .update(`${author?.handle.toLowerCase() ?? ''}\n${text}`)
    .digest('hex')
    .slice(0, 24)}`;

function postFrom(found: Found, page: string): Post {
  return {
    ref: refOf(found),
    url: found.url === null ? null : (URL.parse(found.url, page)?.href ?? null),
    author: found.author,
    is_bot: found.is_bot === true,
    is_hidden: false,
    title: found.title?.trim() ?? '',
    text: found.text.trim(),
    is_whole: true,
    in_reply_to: found.in_reply_to,
    posted_at: found.posted_at,
    language: null,
    links: [...(found.links ?? [])],
    numbers: {},
  };
}

/** Structured data: a post holds its comments. */
const kindsOfPost =
  /^(?:https?:\/\/schema\.org\/)?(?:Comment|Answer|Question|DiscussionForumPosting|SocialMediaPosting|BlogPosting|Review)$/;
const oneOrMore = (value: unknown): unknown[] =>
  Array.isArray(value) ? value : value == null ? [] : [value];
const string = (value: unknown): string | null =>
  typeof value === 'string' && value.trim() !== '' ? value : null;
const record = z.record(z.string(), z.unknown());

function fromData(document: Node): Found[] {
  const found: Found[] = [];
  const walk = (value: unknown, above: string | null, depth: number): void => {
    if (depth > 40 || found.length >= postsMost) return;
    if (Array.isArray(value)) {
      for (const one of value) walk(one, above, depth + 1);
      return;
    }
    const read = record.safeParse(value);
    if (!read.success) return;
    const node = read.data;
    const isPost = oneOrMore(node['@type']).some(
      (type) => typeof type === 'string' && kindsOfPost.test(type),
    );
    let own = above;
    if (isPost) {
      const by = record.safeParse(oneOrMore(node.author)[0]);
      const author = by.success
        ? authorFrom(string(by.data.alternateName) ?? string(by.data.name), string(by.data.url))
        : authorFrom(string(node.author), null);
      const text = string(node.text) ?? string(node.articleBody) ?? '';
      const post: Found = {
        ref: string(node['@id']) ?? string(node.identifier),
        url: string(node.url),
        author,
        title: string(node.headline) ?? string(node.name),
        text: textOfPage(text).slice(0, textMost),
        posted_at: momentOf(string(node.datePublished) ?? string(node.dateCreated)),
        in_reply_to: above,
      };
      if (author !== null && (post.text !== '' || post.title)) {
        found.push(post);
        own = refOf(post);
      }
    }
    for (const [name, part] of Object.entries(node)) {
      if (name !== 'author' && typeof part === 'object') walk(part, own, depth + 1);
    }
  };
  for (const element of elementsOf(document)) {
    if (element.tagName !== 'script' || attribute(element, 'type') !== 'application/ld+json') continue;
    const [text] = inside(element);
    if (text === undefined || !('value' in text)) continue;
    try {
      walk(JSON.parse(text.value), null, 0);
    } catch {
      // A page may hold data that is broken. Its marks say the same.
    }
  }
  return found;
}

interface Way {
  readonly is: (element: Element) => boolean;
  /** `own`: the elements of this post, without those of the posts in it. */
  readonly read: (element: Element, own: readonly Element[]) => Omit<Found, 'in_reply_to'> | null;
  readonly above?: (element: Element) => string | null;
}

const hasProp = (name: string) => (element: Element) =>
  (attribute(element, 'itemprop') ?? '').split(/\s+/).includes(name);
const linksIn = (elements: readonly Element[], page: string): string[] =>
  elements.flatMap((one) => {
    const href = one.tagName === 'a' ? attribute(one, 'href') : null;
    const url = href === null ? null : URL.parse(href, page);
    return url === null || !/^https?:$/.test(url.protocol) ? [] : [url.href];
  });
const timeOf = (own: readonly Element[]): string | null => {
  const time = own.find((one) => one.tagName === 'time' && attribute(one, 'datetime') !== null);
  return time === undefined ? null : momentOf(attribute(time, 'datetime'));
};
const partsOf = (body: Element | undefined): readonly Element[] =>
  body === undefined ? [] : [body, ...elementsOf(body)];

const marked = (page: string): Way => ({
  is: (element) =>
    attribute(element, 'itemscope') !== null && kindsOfPost.test(attribute(element, 'itemtype') ?? ''),
  read(element, own) {
    const value = (name: string): string | null => {
      const at = own.find(hasProp(name));
      if (at === undefined) return null;
      return (
        attribute(at, 'datetime') ??
        attribute(at, 'content') ??
        attribute(at, 'href') ??
        (wordsOf(at) || null)
      );
    };
    const by = own.find(hasProp('author'));
    const name = by === undefined ? null : first(by, hasProp('name'));
    const profile =
      by === undefined ? null : by.tagName === 'a' ? by : first(by, (one) => one.tagName === 'a');
    const body = own.find(hasProp('text')) ?? own.find(hasProp('articleBody'));
    return {
      ref: attribute(element, 'id'),
      url: value('url'),
      author:
        by === undefined
          ? null
          : authorFrom(
              name === null ? wordsOf(by) : (attribute(name, 'content') ?? wordsOf(name)),
              profile === null ? null : attribute(profile, 'href'),
            ),
      title: value('headline'),
      text: body === undefined ? '' : (attribute(body, 'content') ?? wordsOf(body)),
      posted_at: momentOf(value('datePublished') ?? value('dateCreated')) ?? timeOf(own),
      links: linksIn(partsOf(body), page),
    };
  },
});

/** Reddit's page of today, and the plain one that it keeps beside it. */
const reddit = (page: string): Way => ({
  is: (element) =>
    /^shreddit-(?:comment|profile-comment|post)$/.test(element.tagName) ||
    (attribute(element, 'data-fullname') !== null && /\bthing\b/.test(classesOf(element))),
  read(element, own) {
    const plain = attribute(element, 'data-fullname');
    const body =
      own.find((one) => /\busertext-body\b/.test(classesOf(one))) ??
      own.find((one) => attribute(one, 'slot') === 'comment' || attribute(one, 'slot') === 'text-body') ??
      own.find((one) => /-post-rtjson-content$|^comment-content/.test(attribute(one, 'id') ?? ''));
    const title =
      attribute(element, 'post-title') ??
      own.filter((one) => one.tagName === 'a' && /\btitle\b/.test(classesOf(one))).map(wordsOf)[0] ??
      null;
    const author = attribute(element, 'data-author') ?? attribute(element, 'author');
    const stamp = attribute(element, 'data-timestamp');
    const to = attribute(element, 'content-href') ?? attribute(element, 'data-url');
    const toUrl = to === null ? null : URL.parse(to, page);
    return {
      ref: plain ?? attribute(element, 'thingid') ?? attribute(element, 'id'),
      url: attribute(element, 'data-permalink') ?? attribute(element, 'permalink'),
      author: author === null || author === '[deleted]' ? null : authorFrom(author, null),
      // The plain page names the thread over a comment, and that is no word of its author.
      title: plain?.startsWith('t1_') ? null : title,
      text: body === undefined ? '' : wordsOf(body),
      posted_at:
        stamp !== null && /^\d{13}$/.test(stamp)
          ? new Date(Number(stamp)).toISOString()
          : (momentOf(attribute(element, 'created') ?? attribute(element, 'created-timestamp')) ??
            timeOf(own)),
      links: [...linksIn(partsOf(body), page), ...(toUrl === null ? [] : [toUrl.href])],
      is_bot: /^automoderator$/i.test(author ?? ''),
    };
  },
  above: (element) => attribute(element, 'parentid'),
});

const profilePath = /\/(?:users?|u|members?|profiles?|people|author)\/[^/?#]+|\/@[^/?#]+|\/~[^/?#]+/i;
const ownAddress =
  /#(?:comment|post|reply|c|p|msg)?[-_]?\d+$|\/(?:comment|comments|posts?|replies)\/[\w-]+\/?$/i;

/** By the names that forums and comment boxes give: a post that names no author or no words is none. */
const byClass = (page: string): Way => ({
  is: (element) =>
    /^(?:article|li|div|section|tr|table)$/.test(element.tagName) &&
    /(?:^|\s)(?:[\w-]*[-_])?(?:comment|reply|post|message)(?:[-_](?:item|row|container|wrapper|\d+))?(?:\s|$)/.test(
      classesOf(element),
    ) &&
    attribute(element, 'id') !== null,
  read(element, own) {
    const by = own.find(
      (one) =>
        /(?:^|[\s_-])(?:author|user-?name|commenter|poster|nick(?:name)?)(?:[\s_-]|$)/.test(classesOf(one)) &&
        wordsOf(one) !== '',
    );
    const profile =
      own.find((one) => one.tagName === 'a' && profilePath.test(attribute(one, 'href') ?? '')) ?? null;
    const body = own.find((one) =>
      /(?:^|\s)(?:[\w-]*[-_])?(?:body|content|text|message-?body|entry-content|markdown|prose)(?:\s|$)/.test(
        classesOf(one),
      ),
    );
    if (body === undefined) return null;
    const link = own.find((one) => one.tagName === 'a' && ownAddress.test(attribute(one, 'href') ?? ''));
    const link_to = link === undefined ? null : attribute(link, 'href');
    const name =
      by !== undefined
        ? (wordsOf(by)
            .split('\n')[0]
            ?.replace(/^by\s+/i, '') ?? null)
        : profile === null
          ? null
          : wordsOf(profile);
    return {
      ref: attribute(element, 'id'),
      url: link_to,
      author: authorFrom(name, profile === null ? null : attribute(profile, 'href')),
      text: wordsOf(body),
      posted_at: timeOf(own),
      links: linksIn(partsOf(body), page),
    };
  },
});

function read(document: Node, way: Way): Found[] {
  const found: Found[] = [];
  const walk = (node: Node, above: string | null): void => {
    for (const child of inside(node)) {
      if (!isElement(child)) continue;
      let own = above;
      if (way.is(child) && found.length < postsMost) {
        const elements: Element[] = [];
        const gather = (at: Node): void => {
          for (const one of inside(at)) {
            if (!isElement(one) || way.is(one)) continue;
            elements.push(one);
            gather(one);
          }
        };
        gather(child);
        const got = way.read(child, elements);
        if (got !== null && got.author !== null && (got.text !== '' || got.title)) {
          const post: Found = { ...got, in_reply_to: way.above?.(child) ?? above };
          found.push(post);
          own = refOf(post);
        }
      }
      walk(child, own);
    }
  };
  walk(document, null);
  return found;
}

const toLink = /^\s*(?:- )?link(?: e\d+)?(?: "((?:[^"\\]|\\.)*)")?.* -> (\S+)/;
/** The tree of the broker: a role, a name for what can be used, the words in quotes, and the address of a link. */
function fromTree(tree: string, page: string): Found[] {
  const found: Found[] = [];
  let open: { author: Author; url: string | null; lines: string[]; links: string[] } | null = null;
  const end = () => {
    const text = open?.lines.join('\n').trim() ?? '';
    if (open !== null && text !== '') {
      const { author, url, links } = open;
      found.push({ ref: null, url, author, text, posted_at: null, in_reply_to: null, links });
    }
    open = null;
  };
  for (const line of tree.split('\n')) {
    const [, quoted, address] = toLink.exec(line) ?? [];
    if (address !== undefined) {
      const name = quoted === undefined ? null : quoted.replaceAll(/\\(.)/g, '$1');
      const { pathname = '', hash = '' } = URL.parse(address, page) ?? {};
      const [profile] = profilePath.exec(pathname) ?? [];
      if (profile !== undefined && pathname.replace(/\/$/, '').endsWith(profile)) {
        // The picture of a member and the name beside it are two links to one page.
        if (
          open !== null &&
          open.lines.length === 0 &&
          open.author.names.includes(lastPart(pathname) ?? '')
        ) {
          continue;
        }
        end();
        const author = authorFrom(lastPart(pathname), null);
        if (author !== null) open = { author, url: null, lines: [], links: [] };
        continue;
      }
      if (open === null) continue;
      if (ownAddress.test(`${pathname}${hash}`)) open.url ??= address;
      else if (name !== null && open.lines.length > 0) {
        open.lines.push(name);
        open.links.push(URL.parse(address, page)?.href ?? address);
      }
      continue;
    }
    if (open === null) continue;
    // A line that names an element or begins a region is of the page, and the rest is what somebody wrote.
    if (/^\s*(?:heading|main|navigation|contentinfo|banner|complementary|form)\b/.test(line)) end();
    else if (
      !/^\s*(?:document|button|textbox|image|img|list|listitem|article|region|frame|time)(?:\s+(?:e\d+|").*)?$/.test(
        line,
      ) &&
      !/^\s*\w+ e\d+\b/.test(line)
    ) {
      open.lines.push(line.trim());
    }
  }
  end();
  return found.slice(0, postsMost);
}

/** Every post on the page in its order, each once. */
export function postsOnPage(page: Pick<ReadPage, 'markup' | 'text' | 'url'>): Post[] {
  const { markup, url } = page;
  let found: Found[];
  if (markup === null) {
    found = fromTree(page.text.text, url);
  } else {
    const document = parse(markup);
    // The way that tells most of them is the one that the page was built for.
    found = [
      read(document, reddit(url)),
      fromData(document),
      read(document, marked(url)),
      read(document, byClass(url)),
    ].reduce((best, one) => (one.length > best.length ? one : best), []);
  }
  const posts = new Map<string, Post>();
  for (const one of found) {
    const post = postFrom(one, url);
    if (!posts.has(post.ref)) posts.set(post.ref, post);
  }
  return [...posts.values()];
}

export interface PageElement {
  readonly classes: string;
  readonly attribute: (name: string) => string | null;
  readonly words: string;
}
/** The elements of a page that a caller knows by their names, for what stands beside the posts. */
export const elementsWhere = (markup: string, wanted: (element: Omit<PageElement, 'words'>) => boolean) =>
  [...elementsOf(parse(markup))].flatMap((element): PageElement[] => {
    const found = { classes: classesOf(element), attribute: (name: string) => attribute(element, name) };
    return wanted(found) ? [{ ...found, words: wordsOf(element) }] : [];
  });
