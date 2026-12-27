/**
 * How Mastodon is listened to. Chapter 13 section 4.1: the streams of hashtags with the member's token on their own
 * server, and the search of all texts only where the server offers it. A server without that search answers with an
 * empty list and does not say why, so the streams are always read.
 */
import type { Asked, Conversation, sourceOf } from '@superseo/api/domain/venues/sources';
import { isConnectorError } from '@superseo/connectors';
import { z } from 'zod';
import type { JobContext } from '../context.ts';
import { holdsAll, wordsOf } from './words.ts';

type Source = NonNullable<ReturnType<typeof sourceOf>>;
type Search = Source['search'];
type Read = Parameters<Search>[0];

const listShape = z.object({
  posts: z.array(z.looseObject({ url: z.string(), text: z.string().nullish() })),
});
type Post = z.output<typeof listShape>['posts'][number];

/** Mastodon reads this many names beside the first, and leaves out the rest without a word. */
const besideMost = 4;
/** Longer than this, nobody writes the words of a query together as one hashtag. */
const joinedMost = 3;

const tagOf = (community: string): string | null => /^#([\p{L}\p{M}\p{N}_]+)$/u.exec(community)?.[1] ?? null;
/** An entry of the rulebook for one server has its host as the community. */
const serverOf = (community: string): string | null =>
  /^(?:[\p{L}\p{N}-]+\.)+[\p{L}\p{N}-]+$/u.test(community) ? community.toLowerCase() : null;

/** The streams that a query asks for: of its own hashtags, or of its words where it has none. */
export function streamsOf(query: string, community: string | null): { tag: string; all: string[] }[] {
  const said = [...query.matchAll(/#([\p{L}\p{M}\p{N}_]+)/gu)].flatMap(([, tag]) => tag ?? []);
  const own = community === null ? null : tagOf(community);
  const tags = [...new Set([...said, ...(own === null ? [] : [own])].map((tag) => tag.toLowerCase()))];
  const words = [...new Set(wordsOf(query))];
  const together = ([tag, ...all]: readonly string[]) =>
    tag === undefined ? [] : [{ tag, all: all.slice(0, besideMost) }];
  if (tags.length > 0) return together(tags);
  return [
    ...together(words),
    ...(words.length > 1 && words.length <= joinedMost ? [{ tag: words.join(''), all: [] }] : []),
  ];
}

export function searchMastodon(ctx: JobContext, source: Source): Search {
  return (read, asked) => {
    const { community } = asked;
    const server = community === null ? null : serverOf(community);
    // Neither a hashtag nor a server: it cannot be asked for apart.
    if (community !== null && server === null && tagOf(community) === null) return null;
    return readAll(ctx, source, read, asked, server);
  };
}

async function readAll(
  ctx: JobContext,
  source: Source,
  read: Read,
  asked: Asked,
  server: string | null,
): Promise<readonly Conversation[]> {
  const { query, community } = asked;
  const words = wordsOf(query);
  const since = asked.since === null ? {} : { since: asked.since.toISOString() };
  const byUrl = new Map<string, Post>();
  const keep = (posts: readonly Post[]) => {
    for (const post of posts) {
      if (server === null || URL.parse(post.url)?.hostname.toLowerCase() === server)
        byUrl.set(post.url, post);
    }
  };
  for (const { tag, all } of streamsOf(query, community)) {
    const answer = await read('hashtag_posts', { tag, ...(all.length === 0 ? {} : { all }), ...since });
    keep(listShape.parse(answer).posts.filter(({ text }) => holdsAll(text ?? '', words)));
  }
  try {
    const whole = community === null || server !== null ? query : `${query} ${community}`;
    keep(listShape.parse(await read('search_posts', { query: whole, ...since })).posts);
  } catch (error) {
    // A server may refuse its search to this account. The streams were read all the same.
    if (!isConnectorError(error) || (error.kind !== 'forbidden' && error.kind !== 'not_found')) throw error;
    ctx.log.info({ why: error.message }, 'A Mastodon server has no search for this account');
  }
  const all = [...byUrl.values()];
  // In the form of `venue.search`, whose own reading of an answer it is.
  return (await source.search(async () => ({ posts: all }), { ...asked, community: null })) ?? [];
}
