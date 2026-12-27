import { people } from '@superseo/api/testing';
import { json } from '@superseo/db';
import { buildApproval, buildStandingApproval } from '@superseo/testing/builders/draft';
import { sql } from 'kysely';
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest';
import { webPage } from '../src/testing.ts';
import {
  answerWith,
  comment,
  createWorld,
  day,
  hour,
  minute,
  org_id,
  type World,
} from './placements/world.ts';

let world: World;
beforeAll(async () => {
  world = await createWorld();
  await world.app.staff.owner.ok('connector.key_set', {
    connector_id: String(
      (await world.query(sql`select id from provider_apps where provider = 'product_hunt'`))[0]?.id,
    ),
    credential: { developer_token: 'ph-developer-token-made-up-01' },
  });
});
afterAll(() => world.close());
beforeEach(() => world.reset());

const read = (placement_id: string) => world.run('placement.read_replies', { placement_id });
const says = (kind: string | null, more: object = {}) =>
  world.app.fakes.providers.anthropic.script('sorter.classify', {
    output: { kind, confidence: 0.9, is_hostile: false, warns_account: false, ...more },
  });
const live = (values: object = {}) =>
  world.post({
    state: 'live',
    verified_by: 'api',
    live_verified_at: world.now(),
    posted_at: world.ago(hour),
    replies_until: new Date(world.now().getTime() + 14 * day),
    ...values,
  });
interface Reply {
  id: string;
  state: string;
  kind: string | null;
  reply_kind: string | null;
  task_id: string | null;
  extract: string;
  author_handle: string;
}
const replies = (placement_id: string) =>
  world.query<Reply & Record<string, unknown>>(
    sql`select * from opportunities where placement_id = ${placement_id} order by posted_at, id`,
  );
const taskOf = async (id: string | null | undefined) => world.find('tasks', id ?? '');

/** What released the post alone. */
async function released(placement: { id: string; version: { id: string } }) {
  const { app } = world;
  const standing = await buildStandingApproval(app.build, {
    org_id,
    product_id: world.pad.id,
    venue_id: world.hn.id,
    account_id: world.maker.id,
    state: 'active',
    given_by: people.dana.membershipId,
    given_at: world.ago(4 * day),
    starts_at: world.ago(4 * day),
    examples: json([{}, {}, {}]) as never,
  });
  const approval = await buildApproval(app.build, {
    org_id,
    product_id: world.pad.id,
    draft_version_id: placement.version.id,
    standing_approval_id: standing.id,
    kind: 'standing',
    state: 'used',
    waits_because: null,
    expires_at: null,
    second_reader: 'agreed',
    used_at: world.now(),
    use_by: world.now(),
    leaves_at: world.now(),
  });
  await world.query(sql`update placements set approval_id = ${approval.id} where id = ${placement.id}`);
  return async () => (await world.find('standing_approvals', standing.id)).state;
}

describe('replies under a placement', () => {
  test('are stored once each, as words from outside, and ours and deleted ones are left out', async () => {
    const { id } = await live();
    const at = world.ago(30 * minute);
    world.thread(
      comment(4002, 'reader', 'Lovely, thank you', at),
      comment(4003, 'maker_one', 'Thanks!', at),
      comment(4004, null, null, at),
    );
    says('thanks');
    expect(await read(id)).toMatchObject([{ outcome: 'done' }]);
    const found = await replies(id);
    expect(found).toMatchObject([
      {
        origin: 'reply',
        kind: 'reply',
        reply_kind: 'thanks',
        state: 'new',
        author_handle: 'reader',
        venue_id: world.hn.id,
        product_id: world.pad.id,
        url: 'https://news.ycombinator.com/item?id=4002',
        task_id: null,
      },
    ]);
    expect(found[0]?.extract).toContain('Lovely, thank you');
    expect(await world.eventsOf(found[0]?.id)).toEqual(['opportunity.found']);
    expect((await world.find('placements', id)).replies_checked_at).toEqual(world.now());
    const [asked] = world.app.fakes.providers.anthropic.asked('sorter.classify');
    expect(JSON.stringify(asked)).toContain('<<outside');

    await read(id);
    expect(await replies(id)).toHaveLength(1);
    expect(world.app.fakes.providers.anthropic.asked('sorter.classify')).toHaveLength(1);
    expect(await world.eventsOf(found[0]?.id)).toEqual(['opportunity.found']);
  });

  test.each([['question'], ['objection']])('that are a %s become a task to answer', async (kind) => {
    const { id } = await live();
    world.thread(comment(4002, 'reader', 'Does it sync?', world.ago(minute)));
    says(kind);
    await read(id);
    const [reply] = await replies(id);
    expect(reply).toMatchObject({ state: 'queued', reply_kind: kind });
    expect(await taskOf(reply?.task_id)).toMatchObject({
      kind: 'communities.thread_reply',
      account_id: world.maker.id,
      venue_id: world.hn.id,
      route: 'by_hand',
    });
    await read(id);
    expect(await world.query(sql`select id from tasks where opportunity_id = ${reply?.id}`)).toHaveLength(1);
  });

  test('that report a fault are a task for the team as well', async () => {
    const { id } = await live();
    world.thread(comment(4002, 'reader', 'It crashes on start', world.ago(minute)));
    says('fault_report');
    await read(id);
    const [reply] = await replies(id);
    expect(reply).toMatchObject({ state: 'queued' });
    expect(await world.tasksAbout('opportunity', reply?.id)).toMatchObject([
      { title: 'Look at a fault that somebody reported on Hacker News', state: 'needs_person' },
    ]);
  });

  test('that are hostile get no draft, and stop what released the post alone', async () => {
    const placement = await live({ route: 'api' });
    const standing = await released(placement);
    world.thread(comment(4002, 'reader', 'You are all crooks, how does it work?', world.ago(minute)));
    says('question', { is_hostile: true });
    await read(placement.id);
    const [reply] = await replies(placement.id);
    expect(reply).toMatchObject({ reply_kind: 'hostile', state: 'queued' });
    expect(await taskOf(reply?.task_id)).toMatchObject({
      state: 'needs_person',
      queue_group: 'post_by_hand',
      route: 'by_hand',
    });
    expect(await world.query(sql`select id from drafts where task_id = ${reply?.task_id}`)).toEqual([]);
    expect(await standing()).toBe('paused');
  });

  test('of a moderator who warns the account hold its tasks and pause what posts from it', async () => {
    const placement = await live({ route: 'api' });
    const standing = await released(placement);
    const waits = await world.task({ venue_id: world.hn.id });
    world.thread(comment(4002, 'mod', 'Stop posting this or you are banned', world.ago(minute)));
    says('moderator_note', { warns_account: true });
    await read(placement.id);
    const [reply] = await replies(placement.id);
    expect(await taskOf(reply?.task_id)).toMatchObject({
      title: 'Read what a moderator of Hacker News wrote',
      state: 'needs_person',
    });
    const account = await world.find('accounts', world.maker.id);
    expect(account).toMatchObject({
      standing: 'limited',
      standing_reason: 'A moderator of Hacker News warned the account.',
      recent_activity: { warned_at: world.now().toISOString() },
    });
    expect(await standing()).toBe('paused');
    expect(await taskOf(waits.id)).toMatchObject({ state: 'held' });
    expect(await world.tasksAbout('account', world.maker.id)).toHaveLength(1);
  });

  test('that nobody can sort stay for the person', async () => {
    const { id } = await live();
    world.thread(comment(4002, 'reader', 'Hm.', world.ago(minute)));
    says('question', { confidence: 0.4 });
    await read(id);
    expect(await replies(id)).toMatchObject([
      { kind: 'reply', reply_kind: null, state: 'new', task_id: null },
    ]);
  });

  test('that the maker answered already need no task', async () => {
    const { id } = await live();
    const at = world.ago(minute);
    const own = comment(4003, 'maker_one', 'Yes', at, { parent_id: 4002 });
    world.thread(comment(4002, 'reader', 'Does it sync?', at, { children: [own] }));
    says('question');
    await read(id);
    expect(await replies(id)).toMatchObject([{ reply_kind: 'question', state: 'new', task_id: null }]);
  });

  test('that are taken away end with their task', async () => {
    const { id } = await live();
    world.thread(comment(4002, 'reader', 'Does it sync?', world.ago(minute)));
    says('question');
    await read(id);
    const [before] = await replies(id);
    world.thread();
    await read(id);
    const [after] = await replies(id);
    expect(after?.state).toBe('expired');
    expect(await taskOf(before?.task_id)).toMatchObject({
      state: 'cancelled',
      cancel_reason: 'The reply was taken away',
    });
    expect(await world.eventsOf(before?.task_id)).toContain('task.cancelled');
  });
});

describe('when something is in the way', () => {
  test('a kill switch of the agents stores the replies and sorts them once it is lifted', async () => {
    const { id } = await live();
    const { app } = world;
    world.thread(comment(4002, 'reader', 'Does it sync?', world.ago(minute)));
    says('question');
    await app.staff.owner.ok('kill.org_agents', { org_id, on: true, reason: 'A test of the switch' });
    expect(await read(id)).toMatchObject([{ outcome: 'done' }]);
    expect(await replies(id)).toMatchObject([{ kind: null, state: 'new' }]);
    expect(app.fakes.providers.anthropic.asked('sorter.classify')).toHaveLength(0);
    await app.staff.owner.ok('kill.org_agents', { org_id, on: false, reason: 'The test is over' });
    await read(id);
    expect(await replies(id)).toMatchObject([{ kind: 'reply', state: 'queued' }]);
  });

  test('a model that is down is asked again, without a second row', async () => {
    const { id } = await live();
    world.thread(comment(4002, 'reader', 'Does it sync?', world.ago(minute)));
    for (const provider of [world.app.fakes.providers.anthropic, world.app.fakes.providers.gemini]) {
      provider.fail('sorter.classify', 'overloaded', { times: 20 });
    }
    expect(await read(id)).toMatchObject([{ outcome: 'waits' }]);
    expect(await replies(id)).toMatchObject([{ kind: null }]);
    for (const provider of [world.app.fakes.providers.anthropic, world.app.fakes.providers.gemini]) {
      provider.reset();
      provider.script('sorter.classify', {
        output: { kind: 'question', confidence: 0.9, is_hostile: false, warns_account: false },
      });
    }
    await world.app.clock.advance(11 * minute);
    await world.moving(world.worker.work());
    expect(await replies(id)).toMatchObject([{ kind: 'reply', state: 'queued' }]);
  });

  test('a network that is down is tried again, and marked as looked at after the last try', async () => {
    const { id } = await live();
    world.put('hn.algolia.com/api/v1/items/4001', () => answerWith({}, 503));
    expect(await read(id)).toMatchObject([{ outcome: 'tried_again' }]);
    expect((await world.find('placements', id)).replies_checked_at).toBeNull();
    for (let look = 0; look < 6; look += 1) {
      await world.app.clock.advance(3 * hour);
      await world.moving(world.worker.work());
    }
    expect((await world.find('placements', id)).replies_checked_at).not.toBeNull();
  });

  test('a post that is gone is left to the live check', async () => {
    const { id } = await live();
    world.put('hn.algolia.com/api/v1/items/4001', () => answerWith({ error: 'Not Found' }, 404));
    world.shows(null);
    await world.worker.add('placement.read_replies', { org_id, placement_id: id });
    const ends = await world.moving(world.worker.work());
    expect(ends.map(({ kind }) => kind)).toEqual(['placement.read_replies', 'placement.check_live']);
    expect((await world.find('placements', id)).missed_checks).toBe(1);
  });

  test('LinkedIn, or a post whose two weeks are over, asks for nothing', async () => {
    const linkedin = await world.venue('linkedin', { name: 'LinkedIn' });
    const url = 'https://www.linkedin.com/feed/update/urn:li:activity:1/';
    const closed = await live({ venue_id: linkedin.id, url });
    expect(await read(closed.id)).toMatchObject([{ outcome: 'done' }]);
    expect(world.browser.fetched).not.toContain(url);
    expect((await world.find('placements', closed.id)).replies_checked_at).toEqual(world.now());
    const over = await live({ replies_until: world.ago(minute) });
    expect(await read(over.id)).toMatchObject([{ outcome: 'done' }]);
    expect((await world.find('placements', over.id)).replies_checked_at).toBeNull();
    expect(world.asked).toEqual([]);
  });
});

describe('replies on a page, where no API reads them', () => {
  const url = 'https://forum.example/t/11';
  const post = (n: number, author: string, words: string, more = '') => `
    <article class="post" id="post_${n}"><a class="author" href="/u/${author}">${author}</a>
      <time datetime="${world.ago((40 - n) * minute).toISOString()}">now</time>
      <div class="post-body"><p>${words}</p></div>${more}</article>`;
  const html = (...posts: string[]) =>
    webPage(url, `<html><body><h1>Talk</h1>${posts.join('')}</body></html>`);
  const on = (values: object = {}) => live({ venue_id: world.forum.id, url, ...values });

  test('of a forum are those after ours, each stored once as words from outside', async () => {
    const { id } = await on();
    const talk = [
      post(1, 'asker', 'What do you use for notes?'),
      post(2, 'maker_one', 'I made Pad, and it works offline.'),
      post(3, 'reader', 'Does it sync?'),
    ];
    world.browser.serve(url, html(...talk));
    says('question');
    expect(await read(id)).toMatchObject([{ outcome: 'done' }]);
    const found = await replies(id);
    expect(found).toMatchObject([
      { origin: 'reply', author_handle: 'reader', extract: 'Does it sync?', state: 'queued', url },
    ]);
    expect((await world.find('placements', id)).replies_checked_at).toEqual(world.now());

    world.browser.serve(url, html(...talk, post(4, 'other', 'Thanks for it')));
    says('thanks');
    await read(id);
    expect((await replies(id)).map(({ author_handle }) => author_handle)).toEqual(['reader', 'other']);

    // A page never says that it shows the whole thread.
    world.browser.serve(url, html(...talk.slice(0, 2)));
    await read(id);
    expect((await replies(id)).map(({ state }) => state)).toEqual(['queued', 'new']);
  });

  test('have the same name on another page and are kept apart', async () => {
    const one = await on();
    world.browser.serve(url, html(post(1, 'asker', 'A fine first question?')));
    says('thanks');
    await read(one.id);
    const other = 'https://forum.example/t/12';
    const two = await on({ url: other });
    world.browser.serve(other, webPage(other, html(post(1, 'asker', 'Another one here?')).text));
    says('thanks');
    await read(two.id);
    expect(await replies(one.id)).toHaveLength(1);
    expect(await replies(two.id)).toHaveLength(1);
  });

  test('that stand under what they answer are only those under ours', async () => {
    const { id } = await on();
    world.browser.serve(
      url,
      html(
        post(1, 'maker_one', 'I made Pad, and it works offline.', post(2, 'reader', 'Nice and quick')),
        post(3, 'loud', 'Something else', post(4, 'louder', 'Agreed')),
      ),
    );
    says('thanks');
    await read(id);
    expect((await replies(id)).map(({ author_handle }) => author_handle)).toEqual(['reader']);
  });

  test('are read out of the structured data of a page', async () => {
    const { id } = await on();
    const data = {
      '@type': 'DiscussionForumPosting',
      headline: 'Pad',
      text: 'I made Pad, and it works offline.',
      author: { '@type': 'Person', name: 'maker_one' },
      datePublished: world.ago(hour).toISOString(),
      comment: [
        {
          '@type': 'Comment',
          url: `${url}#c5`,
          text: 'It lost my notes',
          author: { '@type': 'Person', name: 'Rea', url: 'https://forum.example/u/reader' },
          datePublished: world.ago(minute).toISOString(),
        },
      ],
    };
    world.browser.serve(
      url,
      webPage(
        url,
        `<html><head><script type="application/ld+json">${JSON.stringify(data)}</script></head>
        <body><p>${'Words of the page. '.repeat(20)}</p></body></html>`,
      ),
    );
    says('thanks');
    await read(id);
    expect(await replies(id)).toMatchObject([
      { author_handle: 'Rea', extract: 'It lost my notes', url: `${url}#c5` },
    ]);
  });

  test('are read out of the tree of a page that needs a browser', async () => {
    const { id } = await on();
    world.browser.serve(url, webPage(url, '<html><body><script>start()</script></body></html>'));
    world.browser.answer(() => ({
      url,
      title: 'Talk',
      tree: [
        'document "Talk"',
        '  link e1 "maker_one" -> https://forum.example/u/maker_one',
        '  I made Pad, and it works offline.',
        '  link e2 "reader" -> https://forum.example/u/reader',
        '  link e3 "2 minutes ago" -> https://forum.example/t/11#post-3',
        '  Does it sync?',
        '  button e4 "Reply"',
      ].join('\n'),
    }));
    says('thanks');
    await world.runOnPages('placement.read_replies', { placement_id: id });
    expect(await replies(id)).toMatchObject([
      { author_handle: 'reader', extract: 'Does it sync?', url: `${url}#post-3` },
    ]);
    world.browser.answer(() => ({ wall: 'sign_in' }));
  });

  test('behind a sign-in are none, and the reading is over', async () => {
    const { id } = await on();
    world.browser.serve(url, webPage(url, 'Sign in', { status: 401 }));
    expect(await read(id)).toMatchObject([{ outcome: 'done' }]);
    expect(await replies(id)).toEqual([]);
    expect((await world.find('placements', id)).replies_checked_at).toEqual(world.now());
  });
});

describe('the comments of a launch on Product Hunt', () => {
  const launch = 'https://www.producthunt.com/posts/pad';
  const user = (name: string) => ({
    id: name,
    name,
    username: name,
    url: `https://www.producthunt.com/@${name}`,
  });
  const said = (id: string, parentId: string | null, who: string) => ({
    id,
    body: `Words of ${who}`,
    url: `${launch}?comment=${id}`,
    createdAt: world.ago(minute).toISOString(),
    votesCount: 0,
    parentId,
    user: user(who),
  });
  const list = (nodes: unknown[], hasNextPage = false) => ({
    edges: nodes.map((node) => ({ node })),
    pageInfo: { hasNextPage, endCursor: null },
  });
  const answering = (id: string, parent: string, who: string, has = false) => ({
    ...said(id, parent, who),
    replies: { edges: has ? [{ node: { createdAt: world.ago(minute).toISOString() } }] : [] },
  });

  test('are read to the last answer under each, and then what is gone is taken away', async () => {
    const venue = await world.venue('product_hunt', { name: 'Product Hunt' });
    const { id } = await live({ venue_id: venue.id, url: launch });
    const four = ['55', '54', '53', '52'].map((n) => answering(n, '51', `u${n}`, n === '52'));
    const post = {
      id: '1',
      slug: 'pad',
      name: 'Pad',
      tagline: 'Notes',
      description: 'Notes.',
      url: launch,
      website: 'https://www.producthunt.com/r/ABC',
      createdAt: world.ago(hour).toISOString(),
      featuredAt: null,
      votesCount: 4,
      commentsCount: 6,
      user: user('maker_one'),
      topics: { edges: [] },
    };
    let under = four;
    const asked: string[] = [];
    world.put('api.producthunt.com/v2/api/graphql', (_url: URL, body: string) => {
      const { query, variables } = JSON.parse(body) as { query: string; variables: { id?: string } };
      const headers = {
        'x-rate-limit-limit': '6250',
        'x-rate-limit-remaining': '5000',
        'x-rate-limit-reset': '600',
      };
      const answer = (data: unknown) => answerWith({ data }, 200, headers);
      if (query.startsWith('query Thread')) {
        const top = { ...said('51', null, 'u51'), replies: list(under.slice(0, 3), under.length > 3) };
        return answer({ post: { ...post, comments: list([top]) } });
      }
      asked.push(String(variables.id));
      const replies = variables.id === '51' ? under : [answering('56', '52', 'deep')];
      return answer({
        comment: { ...said(String(variables.id), null, `u${variables.id}`), replies: list(replies) },
      });
    });
    for (let n = 0; n < 6; n += 1) says('thanks');
    expect(await read(id)).toMatchObject([{ outcome: 'done' }]);
    const names = async () =>
      (await replies(id)).filter(({ state }) => state === 'new').map(({ author_handle }) => author_handle);
    expect((await names()).toSorted()).toEqual(['deep', 'u51', 'u52', 'u53', 'u54', 'u55']);
    expect(asked).toEqual(['51', '52']);

    under = four.slice(0, 3);
    await read(id);
    expect((await names()).toSorted()).toEqual(['u51', 'u53', 'u54', 'u55']);
  });
});
