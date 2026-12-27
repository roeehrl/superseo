/**
 * A product that listens on Hacker News, X, Reddit and a forum. The real adapters run over answers in the providers'
 * own forms, the forum is a page of the scripted browser, and the scores of the Listener come from a scripted model.
 */
import { codonic, createTestApp, people, type TestApp } from '@superseo/api/testing';
import { buildBrowserProfile } from '@superseo/testing/builders/connections_browser';
import { buildFact, buildProduct, buildProductSource } from '@superseo/testing/builders/product';
import {
  buildAccount,
  buildListeningQuery,
  buildOpportunity,
  buildProductVenue,
  buildVenue,
} from '@superseo/testing/builders/venue';
import { type RawBuilder, sql } from 'kysely';
import * as mastodon from '../../../../packages/connectors/test/mastodon.recordings.ts';
import type { JobEnd } from '../../src/runner.ts';
import { connectProvider, createTestWorker, scriptBrowser } from '../../src/testing.ts';

export const org_id = codonic.id;
export const minute = 60_000;
export const hour = 60 * minute;
export const day = 24 * hour;
export type Row = Record<string, unknown>;

export const answerWith = (json: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(json), { status, headers: { 'content-type': 'application/json', ...headers } });
type Answer = (url: URL) => Response | undefined;

/** The feed of the alert service: its address is a secret of the connection. */
export const feedAddress = 'https://f5bot.com/feed/made-up/feed.json';

export interface Said {
  readonly kind?: string;
  readonly fit: number;
  readonly quote: string;
  readonly risks?: readonly { risk: string; is_blocking: boolean }[];
}

export async function createWorld(
  options: Pick<Parameters<typeof createTestApp>[0] & object, 'plugins'> = {},
) {
  const answers = new Map<string, Answer>();
  const asked: URL[] = [];
  const reach: typeof fetch = async (input, init) => {
    const url = new URL(new Request(input, init).url);
    asked.push(url);
    const found = answers.get(`${url.host}${url.pathname}`)?.(url);
    if (found === undefined) throw new Error(`Nobody expected ${url.href}`);
    return found;
  };
  const app: TestApp = await createTestApp({ ...options, outside: reach });
  const worker = await createTestWorker(app);
  const browser = scriptBrowser(app, () => ({ wall: 'sign_in' }));
  const query = <Found = Row>(statement: RawBuilder<unknown>) =>
    app.owner.transaction(
      { kind: 'job', app: 'app' },
      async (trx) => (await statement.execute(trx)).rows as Found[],
    );
  const venue = async (network: string, community: string | null, values: object = {}) => {
    const [known] = await query<{ id: string }>(
      sql`select id from venues where network = ${network} and community is not distinct from ${community}`,
    );
    const made = known ?? (await buildVenue(app.build, { network, community, name: community ?? network }));
    await query(sql`update venues set verify_state = 'verified', listen_route = 'api', reply_route = 'by_hand',
      stale_after_hours = 48 where id = ${made.id}`);
    for (const [column, value] of Object.entries(values)) {
      await query(sql`update venues set ${sql.ref(column)} = ${value} where id = ${made.id}`);
    }
    return made;
  };
  const pad = await buildProduct(app.build, { org_id, key: 'pad', name: 'Pad', state: 'planned' });
  await buildProductSource(app.build, {
    org_id,
    product_id: pad.id,
    kind: 'site',
    url: 'https://pad.example/',
  });
  const fact = await buildFact(app.build, {
    org_id,
    product_id: pad.id,
    statement: 'Pad works offline.',
    state: 'confirmed',
    is_public: true,
  });
  const hn = await venue('hacker_news', null, { name: 'Hacker News' });
  const reddit = await venue('reddit', null, {
    name: 'Reddit',
    listen_route: 'browser',
    hosts: ['reddit.com', 'www.reddit.com'],
    url: 'https://www.reddit.com/',
    browser_rule: JSON.stringify({ hosts: [] }),
  });
  const x = await venue('x', null, { name: 'X' });
  const forum = await venue('forum', null, {
    name: 'Forum',
    listen_route: 'browser',
    hosts: ['forum.example'],
    url: 'https://forum.example/',
  });
  const maker = await buildAccount(app.build, {
    org_id,
    venue_id: hn.id,
    owner_id: people.lin.membershipId,
    handle: 'maker_one',
    standing: 'good',
  });
  const redditor = await buildAccount(app.build, {
    org_id,
    venue_id: reddit.id,
    owner_id: people.lin.membershipId,
    handle: 'pad_maker',
    standing: 'good',
  });
  await buildBrowserProfile(app.build, {
    org_id,
    account_id: redditor.id,
    state: 'ready',
    signed_in_origins: ['https://www.reddit.com'],
  });

  // Before any test moves the clock past the sign-in of the staff.
  const connections = {
    x: await connectProvider(app, {
      org_id,
      provider: 'x',
      credential: {
        client_id: 'the-client',
        client_secret: 'the-client-secret',
        access_token: 'made-up-access-token',
        refresh_token: 'made-up-refresh-token',
        owns_app: false,
      },
    }),
    alerts: await connectProvider(app, {
      org_id,
      provider: 'reddit_alert_service',
      credential: { feed_url: feedAddress, notice_secret: 'made-up-notice-secret' },
      values: { external_id: 'f5bot' },
    }),
    mastodon: await connectProvider(app, {
      org_id,
      provider: 'mastodon',
      credential: mastodon.credential,
      values: { host: mastodon.host, external_id: mastodon.mina.id, scopes: ['read'] },
    }),
  };
  const connect = async (which: keyof typeof connections) => {
    await query(sql`update connections set state = 'healthy', state_reason = null, quota = '{}'
      where id = ${connections[which]}`);
    return connections[which];
  };

  let began = app.clock.now();
  const now = () => app.clock.now();
  const ago = (ms: number) => new Date(now().getTime() - ms);

  /** `running` while the clock moves on: an adapter that calls twice waits for the pace of its provider. */
  async function moving<Result>(running: Promise<Result>): Promise<Result> {
    let isOver = false;
    const over = () => {
      isOver = true;
    };
    running.then(over, over);
    const isBusy = async () => {
      const { rows } = await worker.pool.query<{ busy: boolean }>(`
        select exists (select from pg_stat_activity where datname = current_database()
          and pid <> pg_backend_pid() and state <> 'idle') as busy`);
      return rows[0]?.busy === true;
    };
    while (!isOver) {
      for (let turn = 0; turn < 50 && !isOver; turn += 1) await new Promise((next) => setImmediate(next));
      if (!isOver && app.clock.waiting > 0 && !(await isBusy())) await app.clock.advance(250);
    }
    return running;
  }
  const work = () => moving(worker.work());
  /** The queue's own clock, whose jobs wait for the pace of a provider as others do. */
  const tick = () => moving(worker.tick());

  return {
    app,
    worker,
    browser,
    asked,
    pad,
    fact,
    hn,
    reddit,
    x,
    forum,
    maker,
    redditor,
    venue,
    query,
    now,
    ago,
    work,
    tick,
    moving,
    connect,
    put: (address: string, answer: Answer | object) =>
      answers.set(address, typeof answer === 'function' ? (answer as Answer) : () => answerWith(answer)),
    listen: (venue_id: string, words: string, values: object = {}) =>
      buildListeningQuery(app.build, {
        org_id,
        product_id: pad.id,
        venue_id,
        query: words,
        next_poll_at: now(),
        ...values,
      }),
    conversation: (venue_id: string, values: object = {}) =>
      buildOpportunity(app.build, { org_id, product_id: pad.id, venue_id, ...values }),
    tie: (venue_id: string, values: object = {}) =>
      buildProductVenue(app.build, { org_id, product_id: pad.id, venue_id, state: 'active', ...values }),
    one: async (table: string, id: string) => (await app.find(table as 'tasks', id)) as Row,
    all: () =>
      query(sql`select * from opportunities where org_id = ${org_id} order by created_at, conversation_key`),
    eventsOf: async (id: unknown) =>
      (await app.events()).filter(({ record_id }) => record_id === id).map(({ name }) => name),
    runs: (type = 'listener') =>
      query(sql`select r.*, (select c.content -> 'request' -> 'brief' from run_content c
          where c.org_id = r.org_id and c.run_id = r.id and c.kind = 'job' and not c.is_shadow
          order by c.created_at limit 1) as brief
        from runs r where r.org_id = ${org_id} and r.agent_type = ${type} and r.created_at > ${began}
        order by r.created_at, r.source_kind nulls first, r.id`),
    /** Scores for the conversations by their ids, after so many answers that are none. */
    script(scores: Readonly<Record<string, Said>>, badFirst = 0) {
      const output = {
        opportunities: Object.entries(scores).map(([opportunity_id, { kind, fit, quote, risks }]) => ({
          opportunity_id,
          kind: kind ?? 'question',
          fit,
          reasons: [
            {
              reason: 'It asks for this',
              evidence: { quote, from: 'thread', source: 'the thread', read_at: now().toISOString() },
            },
          ],
          risks: risks ?? [],
          fact_ids: [fact.id],
          missing_fact: null,
          says_no_vendors: false,
          route: null,
          text_tier: null,
        })),
      };
      let asks = 0;
      const answer = () => {
        asks += 1;
        // An answer in no form that the Listener knows: the run fails once it had enough of them.
        return { output: asks <= badFirst ? { nothing: true } : output };
      };
      for (const provider of [app.fakes.providers.anthropic, app.fakes.providers.gemini])
        provider.script('listener.score', answer);
      return { asks: () => asks };
    },
    /** Runs one kind alone, and answers how it ended. What it queued is left in the queue. */
    async run(kind: Parameters<typeof worker.add>[0], payload: object): Promise<JobEnd[]> {
      await worker.add(kind, { org_id, ...payload });
      return (await work()).filter((end) => end.kind === kind);
    },
    async reset() {
      app.clock.advance(1_000);
      began = now();
      app.clock.advance(1_000);
      answers.clear();
      asked.length = 0;
      browser.answer(() => ({ wall: 'sign_in' }));
      app.fakes.providers.anthropic.reset();
      app.fakes.providers.gemini.reset();
      await worker.pool.query('delete from graphile_worker._private_jobs');
      await query(sql`delete from opportunities where org_id = ${org_id}`);
      await query(sql`delete from browser_sessions where org_id = ${org_id}`);
      await query(sql`delete from tasks where org_id = ${org_id}`);
      await query(sql`delete from placements where org_id = ${org_id}`);
      await query(sql`delete from listening_queries where org_id = ${org_id}`);
      await query(sql`delete from product_venues where org_id = ${org_id}`);
      await query(sql`delete from org_venue_overrides where org_id = ${org_id}`);
      await query(sql`update connections set state = 'lost', state_reason = 'Its sign-in ended.'
        where org_id = ${org_id}`);
      await query(sql`delete from feature_switches where org_id = ${org_id}`);
      await query(sql`update products set paused = false where org_id = ${org_id}`);
      await query(sql`update accounts set standing = 'good', paused_at = null, recent_activity = '{}',
        promotional_share = null, karma = null, created_on = null where org_id = ${org_id}`);
    },
    async close() {
      await worker.close();
      await app.close();
    },
  };
}
export type World = Awaited<ReturnType<typeof createWorld>>;

const seconds = (at: Date) => Math.floor(at.getTime() / 1000);
export const search = 'hn.algolia.com/api/v1/search_by_date';
/** A question as the search of Hacker News gives it. */
export const hit = (id: number, at: Date, title: string, text = '', author = 'asker') => ({
  objectID: String(id),
  _tags: ['story', `author_${author}`, `story_${id}`],
  created_at_i: seconds(at),
  author,
  title,
  story_text: text,
  url: null,
  points: 4,
  num_comments: 1,
});
export const hits = (...found: unknown[]) => ({ hits: found, page: 0, nbPages: 1 });
/** A story with its answers, as the two addresses of Hacker News show them. */
export function showStory(world: World, id: number, at: Date, text: string, ...replies: [string, string][]) {
  world.put(`hacker-news.firebaseio.com/v0/item/${id}.json`, {
    id,
    type: 'story',
    by: 'asker',
    time: seconds(at),
    title: 'Ask HN: a notes app?',
    text,
    score: 4,
    descendants: replies.length,
  });
  const item = (one: object) => ({
    title: null,
    url: null,
    points: null,
    children: [],
    created_at_i: seconds(at),
    story_id: id,
    parent_id: id,
    ...one,
  });
  world.put(`hn.algolia.com/api/v1/items/${id}`, {
    ...item({ id, type: 'story', author: 'asker', text, title: 'Ask HN: a notes app?', parent_id: null }),
    children: replies.map(([author, words], index) =>
      item({ id: id + index + 1, type: 'comment', author, text: words }),
    ),
  });
}
