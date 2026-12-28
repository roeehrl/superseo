/**
 * The matches of the alert service in the three ways they arrive: an item of its JSON feed, the body of its
 * webhook, which has the same form, and a mail. Chapter 13 section 4.1. https://f5bot.com/docs-api
 *
 * Reddit itself is never called. What is known of a thread is what the service sent.
 */
import { z } from 'zod';
import type { Credential } from '../../core/adapter.ts';
import { decodeWords } from '../../core/entities.ts';
import { type Conversation, linksIn, plainText } from '../hacker_news/conversation.ts';

export const itemSchema = z.object({
  id: z.string().min(1).max(200),
  url: z.url(),
  title: z.string(),
  content_html: z.string().default(''),
  content_html_raw: z.string().optional(),
  date_published: z.iso.datetime({ offset: true }),
  group: z.string().optional(),
  username: z.string().optional(),
  tags: z.array(z.string()).default([]),
});
export type Item = z.infer<typeof itemSchema>;

export type Match = Conversation & {
  /** The words that were found, as the service watches them. */
  readonly keyword: string | null;
  /** The subreddit, without `r/`. */
  readonly community: string | null;
};

const isReddit = (host: string) =>
  host === 'reddit.com' || host.endsWith('.reddit.com') || host === 'redd.it';

/** The address on Reddit that a link leads to, also through the service's own counting address. */
export function redditUrlOf(link: string): URL | null {
  if (!URL.canParse(link)) return null;
  const url = new URL(link);
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
  if (isReddit(url.hostname)) return url;
  for (const value of url.searchParams.values()) {
    if (URL.canParse(value) && isReddit(new URL(value).hostname)) return new URL(value);
  }
  return null;
}

interface Place {
  readonly ref: string;
  readonly url: string;
  readonly kind: 'post' | 'comment';
  readonly conversation_ref: string | null;
  readonly community: string | null;
}

/** `/r/<community>/comments/<post>/<words>/<comment>`, with Reddit's own `t3_` and `t1_` names. */
function placeOf(url: URL): Place {
  const href = `https://www.reddit.com${url.pathname}`;
  const found = /^\/r\/(\w+)\/comments\/(\w+)(?:\/[^/]*(?:\/(\w+))?)?/.exec(url.pathname);
  if (found === null) {
    return { ref: href, url: href, kind: 'post', conversation_ref: null, community: null };
  }
  const [, community = null, post = '', comment] = found;
  return {
    ref: comment === undefined ? `t3_${post}` : `t1_${comment}`,
    url: href,
    kind: comment === undefined ? 'post' : 'comment',
    conversation_ref: `t3_${post}`,
    community,
  };
}

function matchOf(
  place: Place,
  facts: { title: string | null; html: string; author: string | null; at: string; keyword: string | null },
): Match {
  const { author } = facts;
  return {
    ...place,
    in_reply_to: null,
    title: facts.title,
    text: plainText(facts.html),
    author:
      author === null || author === ''
        ? null
        : { handle: author, name: null, url: `https://www.reddit.com/user/${encodeURIComponent(author)}` },
    posted_at: new Date(facts.at).toISOString(),
    replies: null,
    score: null,
    tags: [],
    links: linksIn(facts.html),
    keyword: facts.keyword,
  };
}

/** Null for a match that is not of Reddit: the service watches other sites too. */
export function ofItem(item: Item): Match | null {
  const url = redditUrlOf(item.url);
  if (url === null) return null;
  const [keyword = null, source] = item.tags;
  // "<keyword> - Reddit Comments - <title of the post>"
  const prefix = keyword !== null && source !== undefined ? `${keyword} - ${source} - ` : '';
  const title = item.title.startsWith(prefix) ? item.title.slice(prefix.length) : item.title;
  const place = placeOf(url);
  return matchOf(source?.includes('Comment') === true ? { ...place, kind: 'comment' } : place, {
    title: decodeWords(title),
    html: item.content_html_raw ?? item.content_html,
    author: item.username ?? null,
    at: item.date_published,
    keyword,
  });
}

export type ReadMail =
  | { readonly ok: true; readonly matches: Match[] }
  | { readonly ok: false; readonly why: 'other_sender'; readonly message: string };

/** `F5Bot <alerts@example.com>` or the address alone. */
const addressIn = (from: string) => (/<([^<>]+)>\s*$/.exec(from)?.[1] ?? from).trim().toLowerCase();

/**
 * The matches of a mail of the alert service: every link of it that leads to a post or a comment on Reddit,
 * with the words of the link as its title. No service publishes the form of its mail, so nothing else of it
 * is read. A mail from another address than the connection names is refused. Anybody can write any address as
 * the sender, so whoever takes the mail in gives only one whose sender the mail server has verified.
 */
export function readMail(mail: {
  readonly from: string;
  readonly credential: Credential;
  readonly html?: string | undefined;
  readonly text?: string | undefined;
  readonly received_at: string;
}): ReadMail {
  if (addressIn(mail.from) !== mail.credential.mail_from) {
    return {
      ok: false,
      why: 'other_sender',
      message: 'The mail is not from the address of the alert service',
    };
  }
  const found = new Map<string, Match>();
  const add = (link: string, title: string) => {
    const url = redditUrlOf(link);
    if (url === null || !url.pathname.includes('/comments/')) return;
    const place = placeOf(url);
    const words = plainText(title);
    if (found.has(place.ref)) return;
    found.set(
      place.ref,
      matchOf(place, {
        title: words === '' || /^https?:\/\//.test(words) ? null : words,
        html: '',
        author: null,
        at: mail.received_at,
        keyword: null,
      }),
    );
  };
  for (const [, href = '', words = ''] of (mail.html ?? '').matchAll(
    /<a\b[^>]*?\shref\s*=\s*"([^"]*)"[^>]*>([\s\S]*?)<\/a>/gi,
  )) {
    add(decodeWords(href), words);
  }
  for (const [link] of (mail.text ?? '').matchAll(/https?:\/\/[^\s<>"')\]]+/g)) add(link, '');
  return { ok: true, matches: [...found.values()] };
}
