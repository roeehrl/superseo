import { codonic, people } from '@superseo/api/testing';
import { loadConnectors } from '@superseo/connectors';
import { buildConnection } from '@superseo/testing/builders/connections_browser';
import { buildVenue } from '@superseo/testing/builders/venue';
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest';
import { type BrowserApp, createBrowserApp } from '../browser/world.ts';

let app: BrowserApp;
const org_id = codonic.id;

beforeAll(async () => {
  app = await createBrowserApp({ fake: ['connectors'] });
});
afterAll(() => app.close());

interface Asked {
  provider: string;
  connection_id: string | null;
  method: string;
  args: Record<string, unknown>;
}
let asked: Asked[] = [];
/** What each method answers. */
const answers = (by: Readonly<Record<string, unknown>>) =>
  app.fakes.connectors.answer((request: unknown) => {
    const given = request as Asked;
    asked.push(given);
    return by[`${given.provider}:${given.method}`] ?? by[given.method];
  });
beforeEach(() => {
  asked = [];
});

const places = new Map<string, Promise<{ id: string }>>();
/** A network has one entry, so one that a test before made is used again. */
function place(network: string, community: string | null = null, more: object = {}) {
  const key = `${network}/${community}`;
  const made =
    places.get(key) ??
    buildVenue(app.build, {
      network,
      community,
      name: community ?? network,
      verify_state: 'verified',
      listen_route: 'api',
      ...more,
    });
  places.set(key, made);
  return made;
}
const post = (n: number, more: object = {}) => ({
  ref: `${n}`,
  url: `https://place.example/${n}`,
  title: `Cookie banner ${n}`,
  text: 'How do I block it?',
  author: { handle: `writer-${n}` },
  posted_at: '2027-01-11T10:00:00.000Z',
  replies: n,
  score: 5,
  ...more,
});

describe('venue.search', () => {
  test('answers where each conversation is, and gives its words as text from outside', async () => {
    const { id: venue_id } = await place('hacker_news');
    answers({ search_posts: { posts: [post(1), post(2, { in_reply_to: '1' }), post(3)], next_until: null } });
    const answer = await app.as.member.call('venue.search', {
      venue_id,
      query: 'cookie banner',
      since: '2027-01-01T00:00:00Z',
      limit: 2,
    });
    expect(asked).toMatchObject([
      {
        provider: 'hacker_news',
        connection_id: null,
        method: 'search_posts',
        args: { query: 'cookie banner', since: '2027-01-01T00:00:00.000Z' },
      },
    ]);
    expect(answer).toMatchObject({
      status: 'ok',
      data: {
        venue: { id: venue_id },
        route: 'api',
        provider: 'hacker_news',
        since: '2027-01-01T00:00:00.000Z',
        results: [
          { position: 1, url: 'https://place.example/1', kind: 'post', replies: 1, score: 5 },
          { position: 2, url: 'https://place.example/2', kind: 'comment' },
        ],
        has_more: true,
      },
    });
    const { data, outside } = answer as unknown as {
      data: unknown;
      outside: { source: string; text: string }[];
    };
    expect(JSON.stringify(data)).not.toMatch(/writer|block it/);
    expect(outside).toMatchObject([
      { source: 'https://place.example/1', text: 'Cookie banner 1\nBy writer-1\nHow do I block it?' },
      { source: 'https://place.example/2' },
    ]);
  });

  test('asks each network as its adapter takes it', async () => {
    for (const provider of ['bluesky', 'mastodon', 'youtube', 'dev_to', 'x', 'threads', 'github']) {
      await buildConnection(app.build, { org_id, provider, state: 'healthy' });
    }
    await buildConnection(app.build, { org_id, provider: 'reddit_alert_service', state: 'healthy' });
    const single = { posts: [{ id: '1', url: 'https://x.example/1', text: 'Cookie banner', author: 'w' }] };
    answers({
      search_posts: { posts: [post(1, { community: 'r/webdev' }), post(2, { title: 'Else', text: '' })] },
      'x:search_posts': single,
      'threads:search_posts': single,
      topics: [{ slug: 'privacy' }],
      search_issues: { threads: [{ url: 'https://g.example/1', title: 'A', body: 'b', comments: 3 }] },
      search_discussions: { threads: [] },
    });
    const search = async (network: string, community: string | null = null, more: object = {}) => {
      const { id: venue_id } = await place(network, community);
      return app.as.member.ok('venue.search', {
        venue_id,
        query: 'cookie banner',
        since: '2027-01-01T00:00:00Z',
        language: 'en',
        ...more,
      });
    };
    const one = { results: [{ position: 1 }], has_more: false };
    // These two hand over what has any of the words, or a whole tag.
    expect(await search('lobsters', 'privacy')).toMatchObject(one);
    expect((await search('dev_to', '#privacy')).results).toHaveLength(1);
    expect((await search('dev_to')).results).toHaveLength(2);
    expect((await search('stack_exchange', 'superuser')).results).toHaveLength(2);
    expect((await search('product_hunt')).results).toHaveLength(1);
    expect((await search('bluesky', '#privacy')).results).toHaveLength(2);
    expect((await search('mastodon')).results).toHaveLength(2);
    expect((await search('youtube')).results).toHaveLength(2);
    expect((await search('x', null, { limit: 3 })).results).toHaveLength(1);
    expect((await search('threads')).results).toHaveLength(1);
    expect((await search('github', 'acme/pad')).results).toMatchObject([{ replies: 3, posted_at: null }]);
    expect((await search('reddit', 'WebDev')).results).toHaveLength(1);
    expect((await search('reddit', 'other')).results).toHaveLength(0);

    const argsOf = (provider: string) => asked.filter((each) => each.provider === provider);
    expect(argsOf('bluesky')[0]?.args).toMatchObject({ query: 'cookie banner #privacy', language: 'en' });
    expect(argsOf('x')[0]?.args).toMatchObject({ query: 'cookie banner -is:retweet lang:en', most: 10 });
    expect(argsOf('github').map(({ args }) => args.query)).toEqual([
      'cookie banner repo:acme/pad',
      'cookie banner repo:acme/pad',
    ]);
    // The real adapters take exactly this.
    const adapters = new Map(
      (await loadConnectors()).map((adapter) => [adapter.provider as string, adapter]),
    );
    for (const { provider, method, args } of asked) {
      const read = adapters.get(provider)?.reads[method];
      const taken = read?.args.safeParse(args);
      expect(taken?.success, `${provider} ${method} ${JSON.stringify(taken?.error?.issues)}`).toBe(true);
    }
  });

  test('looks through a site with no such search on the open web', async () => {
    const { id: venue_id } = await place('a_forum', null, {
      listen_route: 'browser',
      hosts: ['forum.example', 'old.example'],
    });
    answers({
      search: { results: [{ url: 'https://forum.example/t/1', title: 'A thread', extract: 'About it' }] },
    });
    const answer = await app.as.member.call('venue.search', {
      venue_id,
      query: 'cookie banner',
      since: '2027-01-01T00:00:00Z',
    });
    expect(asked).toMatchObject([
      {
        provider: 'web_search',
        args: { query: '(site:forum.example OR site:old.example) cookie banner', limit: 20 },
      },
    ]);
    expect(answer).toMatchObject({
      data: {
        route: 'browser',
        provider: 'web_search',
        since: null,
        results: [{ url: 'https://forum.example/t/1', kind: 'page', posted_at: null }],
      },
      outside: [{ source: 'https://forum.example/t/1' }],
    });
  });

  test('says why a place cannot be searched, and what to do instead', async () => {
    const refused = async (network: string, community: string | null, more: object = {}) =>
      app.as.member.refused('venue.search', {
        venue_id: (await place(network, community, more)).id,
        query: 'cookie banner',
      });
    const add = { reason: 'state', next: { operation: 'venue.opportunity_add' } };
    expect(await refused('silent', null, { listen_route: 'none' })).toMatchObject(add);
    expect(await refused('a_chat', null, { listen_route: 'by_hand' })).toMatchObject(add);
    expect(await refused('no_source', null)).toMatchObject(add);
    expect(await refused('no_address', null, { listen_route: 'browser' })).toMatchObject(add);
    // A community that the search of the network cannot be narrowed to.
    expect(await refused('hacker_news', 'show')).toMatchObject(add);
    expect(await refused('github', 'not a repository')).toMatchObject(add);
  });
});

describe('the connection of a search', () => {
  test('is the caller’s own first, one that works before one that does not', async () => {
    // The other organization has none of them.
    const { id: venue_id } = await place('bluesky');
    const input = { venue_id, query: 'cookie banner' };
    expect(await app.other.refused('venue.search', input)).toMatchObject({
      reason: 'state',
      next: { operation: 'connection.connect' },
    });
    const own = await buildConnection(app.build, {
      org_id,
      provider: 'bluesky',
      state: 'healthy',
      owner_id: people.lin.membershipId,
      external_id: 'lin',
    });
    answers({ search_posts: { posts: [] } });
    await app.as.member.ok('venue.search', input);
    expect(asked[0]?.connection_id).toBe(own.id);
    await app.as.admin.ok('venue.search', input);
    expect(asked[1]?.connection_id).not.toBe(own.id);
  });

  test('is refused with the way out where it is lost, paused or was never made', async () => {
    const { id: venue_id } = await place('threads');
    const all = (state: string) =>
      app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
        trx
          .updateTable('connections')
          .set({
            state,
            state_reason: 'Said so',
            paused_at: state === 'paused' ? app.clock.now() : null,
          })
          .where('org_id', '=', org_id)
          .where('provider', '=', 'threads')
          .execute(),
      );
    const refused = () => app.as.member.refused('venue.search', { venue_id, query: 'cookie banner' });
    await all('lost');
    expect(await refused()).toMatchObject({ next: { operation: 'connection.reconnect' } });
    await all('paused');
    expect(await refused()).toMatchObject({ next: { operation: 'connection.resume' } });
    const reddit = await place('reddit');
    const none = await app.other.refused('venue.search', { venue_id: reddit.id, query: 'cookie banner' });
    expect(none).toMatchObject({ reason: 'state', next: { operation: 'connection.connect' } });
    expect(JSON.stringify(none)).toContain('signed in');
  });
});
