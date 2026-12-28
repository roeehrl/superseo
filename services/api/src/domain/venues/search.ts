/** `venue.search`: the conversations of one place, by the route that it is listened to. Chapter 13 section 4. */
import { refuse } from '@superseo/api-contract/ops';
import type { VenueSearch } from '@superseo/api-contract/ops/main/venue';
import type { ReadContext } from '../../context.ts';
import { dataOf } from '../sources/reach.ts';
import { type Entry, refOf } from './entry.ts';
import type { Held } from './override.ts';
import { type Asked, searchNetwork } from './sources.ts';

/** The most hosts of one entry that a search names. */
const mostHosts = 5;

/** A site with no search that the platform may use is looked through on the open web. */
async function searchSite(ctx: ReadContext, entry: Entry, asked: Asked) {
  const hosts = entry.hosts.length > 0 || entry.url === null ? entry.hosts : [new URL(entry.url).hostname];
  if (hosts.length === 0) {
    throw refuse.state(
      'not searchable',
      `The rulebook names no address of ${entry.name}. Add a conversation by its address.`,
      'venue.opportunity_add',
    );
  }
  const sites = hosts
    .slice(0, mostHosts)
    .map((host) => `site:${host}`)
    .join(' OR ');
  const answer = await ctx.call('browser.search', {
    query: `${hosts.length === 1 ? sites : `(${sites})`} ${asked.query}`,
    limit: Math.min(20, asked.limit),
    ...(asked.language === null ? {} : { language: asked.language }),
  });
  const { results } = dataOf(answer);
  for (const text of 'outside' in answer ? (answer.outside ?? []) : []) ctx.outside(text);
  return results;
}

export async function searchPlace(ctx: ReadContext, held: Held, asked: Asked): Promise<VenueSearch> {
  const { entry, routes } = held;
  const route = routes.listen_route;
  if (route === 'none' || route === 'by_hand') {
    throw refuse.state(
      route === 'none' ? 'not listened to' : 'read by hand',
      `The platform does not search ${entry.name}. Add a conversation by its address.`,
      'venue.opportunity_add',
    );
  }
  const place = { venue: refOf(entry), route, query: asked.query };
  // The monitor of Reddit is read in a signed-in session by the Listener. While somebody waits, its alerts answer.
  if (route === 'browser' && entry.network !== 'reddit') {
    const found = await searchSite(ctx, entry, asked);
    return {
      ...place,
      provider: 'web_search',
      since: null,
      results: found.map(({ url }, index) => ({
        position: index + 1,
        url,
        kind: 'page',
        posted_at: null,
        replies: null,
        score: null,
      })),
      has_more: false,
    };
  }
  const { provider, conversations } = await searchNetwork(ctx, entry, asked);
  const shown = conversations.slice(0, asked.limit);
  for (const { url, title, text, author } of shown) {
    ctx.outside({
      from: entry.name,
      source: url,
      read_at: ctx.now,
      text: [title, author === null ? '' : `By ${author}`, text]
        .filter((part) => part.trim() !== '')
        .join('\n'),
    });
  }
  return {
    ...place,
    provider,
    since: asked.since?.toISOString() ?? null,
    results: shown.map(({ url, kind, posted_at, replies, score }, index) => ({
      position: index + 1,
      url,
      kind,
      posted_at: posted_at === null ? null : new Date(posted_at).toISOString(),
      replies,
      score,
    })),
    has_more: conversations.length > shown.length,
  };
}
