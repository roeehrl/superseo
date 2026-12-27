/**
 * Places where Codonic posts, and what they show of it. The real adapters of Hacker News, X and Bluesky run over
 * answers in the providers' own forms (`packages/connectors/test/*.recordings.ts`), and a place without an adapter is
 * a page of the scripted browser.
 */
import { codonic, createTestApp, people, type TestApp } from '@superseo/api/testing';
import { buildDraft, buildPlacement } from '@superseo/testing/builders/draft';
import { buildTask } from '@superseo/testing/builders/plans';
import { buildProduct } from '@superseo/testing/builders/product';
import { buildAccount, buildVenue } from '@superseo/testing/builders/venue';
import { type RawBuilder, sql } from 'kysely';
import { connectProvider, createTestWorker, scriptBrowser } from '../../src/testing.ts';

export const org_id = codonic.id;
export const minute = 60_000;
export const hour = 60 * minute;
export const day = 24 * hour;
type Row = Record<string, unknown>;

export const answerWith = (json: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(json), { status, headers: { 'content-type': 'application/json', ...headers } });

const seconds = (at: Date) => Math.floor(at.getTime() / 1000);
/** A comment as the search of Hacker News keeps it in the tree of its story. */
export const comment = (
  id: number,
  author: string | null,
  text: string | null,
  at: Date,
  more: object = {},
) => ({
  id,
  type: 'comment',
  author,
  created_at_i: seconds(at),
  title: null,
  text,
  url: null,
  parent_id: 4001,
  story_id: 4001,
  points: null,
  children: [],
  ...more,
});
/** A story as Hacker News itself answers it. */
export const story = (at: Date, more: object = {}) => ({
  id: 4001,
  type: 'story',
  by: 'maker_one',
  time: seconds(at),
  title: 'Show HN: Pad',
  text: 'I made Pad, and it works offline.',
  score: 12,
  descendants: 2,
  ...more,
});
export const hit = (id: string, at: Date, text: string) => ({
  objectID: id,
  _tags: ['comment', 'author_maker_one', 'story_4001'],
  created_at_i: seconds(at),
  author: 'maker_one',
  comment_text: text,
  story_id: 4001,
  story_title: 'A story',
  parent_id: 4001,
  points: null,
});

/** `body`: what was sent, for a provider that has one address for every question. */
type Answer = (url: URL, body: string) => Response | undefined;

export async function createWorld() {
  const answers = new Map<string, Answer>();
  const asked: URL[] = [];
  const reach: typeof fetch = async (input, init) => {
    const request = new Request(input, init);
    const url = new URL(request.url);
    asked.push(url);
    const at = `${url.host}${url.pathname}`;
    const found = answers.get(at)?.(url, await request.text());
    if (found === undefined) throw new Error(`Nobody expected ${url.href}`);
    return found;
  };
  const app: TestApp = await createTestApp({ outside: reach });
  const worker = await createTestWorker(app);
  const browser = scriptBrowser(app, () => ({ wall: 'sign_in' }));
  const query = <Found = Row>(statement: RawBuilder<unknown>) =>
    app.owner.transaction(
      { kind: 'job', app: 'app' },
      async (trx) => (await statement.execute(trx)).rows as Found[],
    );
  const venue = async (network: string, values: object = {}) => {
    const [known] = await query<{ id: string }>(
      sql`select id from venues where network = ${network} and community is null`,
    );
    return known ?? buildVenue(app.build, { network, name: network, ...values });
  };
  const pad = await buildProduct(app.build, { org_id, key: 'pad', name: 'Pad', state: 'planned' });
  const hn = await venue('hacker_news', { name: 'Hacker News' });
  const forum = await buildVenue(app.build, { network: 'forum', name: 'Forum', hosts: ['forum.example'] });
  const maker = await buildAccount(app.build, {
    org_id,
    venue_id: hn.id,
    owner_id: people.lin.membershipId,
    handle: 'maker_one',
    standing: 'good',
  });

  const now = () => app.clock.now();
  const ago = (ms: number) => new Date(now().getTime() - ms);
  const find = async (table: string, id: string) => (await app.find(table as 'tasks', id)) as Row;

  /** What an address answers from now on. */
  const put = (address: string, answer: Answer | object | null) =>
    answers.set(address, typeof answer === 'function' ? (answer as Answer) : () => answerWith(answer));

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

  return {
    app,
    worker,
    browser,
    asked,
    pad,
    hn,
    forum,
    maker,
    venue,
    query,
    find,
    now,
    ago,
    put,
    moving,
    connect: (made: Omit<Parameters<typeof connectProvider>[1], 'org_id'>) =>
      connectProvider(app, { org_id, ...made }),
    /** What Hacker News shows of the story, or of the thread under it. */
    shows: (item: unknown) => put('hacker-news.firebaseio.com/v0/item/4001.json', () => answerWith(item)),
    thread: (...children: unknown[]) =>
      put(
        'hn.algolia.com/api/v1/items/4001',
        comment(4001, 'maker_one', 'I made Pad.', ago(hour), { type: 'story', title: 'Pad', children }),
      ),
    /** A post with the text that was approved for it. */
    async post(values: object = {}, body = 'I made Pad, and it works offline.') {
      const { venue_id = hn.id } = values as { venue_id?: string };
      const { draft, version } = await buildDraft(app.build, { org_id, product_id: pad.id, venue_id, body });
      const placement = await buildPlacement(app.build, {
        org_id,
        product_id: pad.id,
        venue_id,
        account_id: venue_id === hn.id ? maker.id : null,
        url: 'https://news.ycombinator.com/item?id=4001',
        route: 'by_hand',
        draft_version_id: version.id,
        ...values,
      });
      return { ...placement, draft, version };
    },
    task: (values: object = {}) =>
      buildTask(app.build, {
        org_id,
        product_id: pad.id,
        kind: 'communities.community_post',
        account_id: maker.id,
        ...values,
      }),
    /** The names of the events about a record, in their order. */
    eventsOf: async (id: unknown) =>
      (await app.events()).filter(({ record_id }) => record_id === id).map(({ name }) => name),
    tasksAbout: (kind: string, id: unknown) =>
      query(
        sql`select * from tasks where record_kind = ${kind} and record_id = ${id} order by created_at, id`,
      ),
    numbers: (metric: string, id: string) =>
      query<{ kind: string | null; value: number; day: string }>(sql`
        select dimensions ->> 'kind' as kind, value::float as value, day::text from metric_snapshots m
        where not exists (select from metric_snapshots n where n.supersedes = m.id) and metric_key = ${metric} and dimensions ->> 'placement' = ${id} order by day, kind`),
    /** Runs one kind, and answers how it ended. */
    async run(kind: Parameters<typeof worker.add>[0], payload: object) {
      await worker.add(kind, { org_id, ...payload });
      return (await moving(worker.work())).filter((end) => end.kind === kind);
    },
    /** The same where a page needs the browser: what it brings up runs too. */
    async runOnPages(kind: Parameters<typeof worker.add>[0], payload: object) {
      await worker.add(kind, { org_id, ...payload });
      return (await moving(browser.workThrough(worker))).filter((end) => end.kind === kind);
    },
    /** Nothing waits, the posts of the last test are gone, and the outside answers nothing. */
    async reset() {
      answers.clear();
      asked.length = 0;
      app.fakes.providers.anthropic.reset();
      await worker.pool.query('delete from graphile_worker._private_jobs');
      await query(sql`delete from opportunities where org_id = ${org_id}`);
      await query(sql`delete from tasks where org_id = ${org_id}`);
      await query(sql`update standing_approvals set state = 'ended', ended_at = ${now()}, end_reason = 'date'
        where org_id = ${org_id} and state in ('active', 'paused')`);
      await query(sql`delete from placements where org_id = ${org_id}`);
      await query(sql`update accounts set standing = 'good', standing_reason = null, recent_activity = '{}',
        unchanged_suggestion_at = null, karma = null, created_on = null where org_id = ${org_id}`);
    },
    async close() {
      await worker.close();
      await app.close();
    },
  };
}
export type World = Awaited<ReturnType<typeof createWorld>>;
