/**
 * What stands in one conversation: its post and what was answered under it. Chapter 13 section 5.1, step 2: the whole
 * thread is read. A network with an API is asked, with the connection that may read it, and any other address is read
 * as the page that a stranger sees.
 */

import { readAddress } from '@superseo/api/domain/venues/conversation';
import { connectionFor, sourceOf, works } from '@superseo/api/domain/venues/sources';
import { extractMost, languageOf } from '@superseo/api/listening';
import { RefusedError } from '@superseo/api-contract/ops';
import { isConnectorError } from '@superseo/connectors';
import type { JobContext } from '../context.ts';
import type { Later } from '../define.ts';
import { asksOf, orWait } from '../github_jobs/reading.ts';
import { contextFor } from '../operation-context.ts';
import { networks, type Post, readerFor } from '../placements_jobs/networks.ts';
import { isLater, readPage } from '../reading/index.ts';
import { isLost } from './failures.ts';

export interface ThreadText {
  readonly title: string;
  readonly text: string;
  /** Every name of the author, the one that is shown first. */
  readonly author: readonly string[];
  readonly posted_at: Date | null;
  readonly language: string | null;
  /** The page says that nobody can answer it any more. */
  readonly is_closed: boolean;
}
export interface ConversationToRead {
  readonly id: string;
  readonly org_id: string;
  readonly product_id: string;
  readonly venue_id: string;
  readonly network: string;
  readonly url: string;
  readonly account_id: string | null;
}

/** The post keeps at least so much of the room, however much was answered. */
const postMost = 5_000;

function joined(post: string, replies: readonly Post[]): string {
  const answers = replies
    .filter(({ is_hidden, text }) => !is_hidden && text.trim() !== '')
    .map(({ author, text }) => `Answer by ${author?.handle ?? 'somebody'}:\n${text.trim()}`)
    .join('\n\n');
  const own = post.trim().slice(0, answers === '' ? extractMost : postMost);
  return [own, answers]
    .filter((part) => part !== '')
    .join('\n\n')
    .slice(0, extractMost);
}
const momentOf = (at: string | null | undefined): Date | null => {
  const time = at == null ? Number.NaN : Date.parse(at);
  return Number.isNaN(time) ? null : new Date(time);
};

/** The day that a page gives itself. The first one is that of the first post. */
export function dateOfPage(markup: string): Date | null {
  const said =
    /<meta\b[^>]*(?:property|name|itemprop)=["'](?:article:published_time|datePublished|date)["'][^>]*\bcontent=["']([^"']+)["']/i.exec(
      markup,
    )?.[1] ??
    /"datePublished"\s*:\s*"([^"]+)"/.exec(markup)?.[1] ??
    /<time\b[^>]*\bdatetime=["']([^"']+)["']/i.exec(markup)?.[1];
  return momentOf(said);
}
/** Who wrote the first post, as the page says it for machines. A page may name its site there, which is no account. */
export function authorOfPage(markup: string): string[] {
  const said =
    /"author"\s*:\s*\[?\s*\{[^{}]*?"name"\s*:\s*"([^"]+)"/.exec(markup)?.[1] ??
    /<meta\b[^>]*(?:property|name)=["'](?:article:author|author)["'][^>]*\bcontent=["']([^"']+)["']/i.exec(
      markup,
    )?.[1];
  return said === undefined ? [] : [said.trim()];
}
/** In the words of the common forums, at the beginning of a line, where a post seldom has them. */
export const saysClosed = (text: string): boolean =>
  /^\W*(?:(?:this|the) )?(?:topic|thread|discussion|question|post|conversation) (?:is|was|has been) (?:now |automatically )?(?:closed|locked|archived)\b/im.test(
    text,
  ) || /\bnew replies are no longer allowed\b|\bnot open for further replies\b/i.test(text);
const languageOfPage = (markup: string): string | null =>
  /<html\b[^>]*\blang=["']?([a-z]{2,3})\b/i.exec(markup)?.[1]?.toLowerCase() ?? null;

/** Null: this address is no conversation of the network, or no connection may read it. */
async function fromNetwork(
  ctx: JobContext,
  at: ConversationToRead,
): Promise<ThreadText | 'gone' | null | Later> {
  if (networks[at.network] === undefined) return null;
  try {
    // Any other page of the network, such as a profile, is read as a page.
    if (readAddress(at.url).network !== at.network && at.network !== 'mastodon') return null;
  } catch (error) {
    if (error instanceof RefusedError) return null;
    throw error;
  }
  const reader = await ctx.inOrg(at.org_id, async (call) => {
    const own = await readerFor(call.trx, at.org_id, at.network, at.account_id);
    if (own !== null) return own;
    // No account answers there yet, and the conversation was found with a connection of the organization all the same.
    const network = networks[at.network];
    const source = sourceOf(at);
    if (network === undefined || source === undefined) return null;
    const connection = await connectionFor(contextFor(call, ctx), source);
    if (connection === undefined || !works(connection.state)) return null;
    return { network, provider: source.provider, connection_id: connection.id, is_own: false };
  });
  if (reader === null) return null;
  const { network, provider, connection_id, is_own } = reader;
  const { ask } = asksOf(ctx, at.org_id, { provider, connection_id });
  const where = { ask, url: at.url, provider_ref: null, handle: null, is_own };
  let read: ThreadText | 'gone' | null = null;
  const waits = await orWait(ctx, async () => {
    const seen = (await network.look?.(where)) ?? null;
    if (seen === null || 'unknown' in seen) return undefined;
    if (!seen.found || seen.post.is_hidden) {
      read = 'gone';
      return undefined;
    }
    const { post } = seen;
    let replies: readonly Post[] = [];
    try {
      replies = (await network.thread?.(where, null))?.replies ?? [];
    } catch (error) {
      // The post alone can be scored. What says that the connection is lost, or when to come back, goes on.
      if (!isConnectorError(error) || isLost(error) || error.may_pass) throw error;
      ctx.log.info({ url: at.url, why: error.message }, 'The answers of a conversation could not be read');
    }
    read = {
      title: post.title,
      text: joined(post.text, replies),
      author: post.author?.names ?? [],
      posted_at: momentOf(post.posted_at),
      language: post.language,
      is_closed: false,
    };
    return undefined;
  });
  return waits ?? read;
}

/** The sentence of `unread` is for the log: a conversation that nobody could read keeps no score. */
export async function readConversation(
  ctx: JobContext,
  at: ConversationToRead,
): Promise<ThreadText | { readonly unread: string } | Later> {
  const known = await fromNetwork(ctx, at);
  if (known === 'gone') return { unread: 'The conversation is not there any more.' };
  if (known !== null) return known;
  const page = await readPage(ctx, {
    org_id: at.org_id,
    url: at.url,
    browser: { product_id: at.product_id, venue_id: at.venue_id, key: `listen.conversation:${at.id}` },
  });
  if (isLater(page)) return page;
  if (!page.ok) return { unread: page.detail };
  const { markup, title, text } = page;
  const words = { title: title ?? '', text: text.text.trim().slice(0, extractMost) };
  return {
    ...words,
    author: markup === null ? [] : authorOfPage(markup),
    posted_at: markup === null ? null : dateOfPage(markup),
    // The words say it best: many a forum leaves every page in the language of its program.
    language: languageOf({ ...words, language: null }) ?? (markup === null ? null : languageOfPage(markup)),
    is_closed: saysClosed(text.text),
  };
}
