/**
 * What the tests of the approved items start from: a Gmail and a dev.to that keep what they are given, an item that
 * a person said yes to by the operations, and stores whose adapters take each call and answer what the test says.
 */
import { codonic, createTestApp, type TestApp } from '@superseo/api/testing';
import { buildTask } from '@superseo/testing/builders/plans';
import { buildProduct } from '@superseo/testing/builders/product';
import { buildVenue } from '@superseo/testing/builders/venue';
import { type RawBuilder, sql } from 'kysely';
import { createPlaces } from '../../../api/test/routes/main/approval/world.ts';
import { mailVenue, noteDraft } from '../../../api/test/routes/main/outreach/world.ts';
import { answerDraft, asking, running } from '../../../api/test/routes/main/thread/world.ts';
import { connectProvider, createTestWorker, type TestWorkerOptions } from '../../src/testing.ts';
import { checkedCalls, type Said } from './outgoing.ts';

export const org_id = codonic.id;
export const minute = 60_000;
export const hour = 60 * minute;
export const answerWith = (json: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(json), { status, headers: { 'content-type': 'application/json', ...headers } });

const gmail = 'https://gmail.googleapis.com/gmail/v1/users/me';
export interface Kept {
  readonly id: string;
  readonly threadId: string;
  readonly at: number;
  readonly headers: Record<string, string>;
  readonly text: string;
  readonly label: 'SENT' | 'INBOX';
}
const wordsOf = (raw: string) => {
  const [head = '', ...body] = Buffer.from(raw, 'base64url').toString().split('\r\n\r\n');
  const lines = head.replaceAll(/\r\n[ \t]/g, ' ').split('\r\n');
  return {
    headers: Object.fromEntries(
      lines.map((line) => [line.slice(0, line.indexOf(':')), line.slice(line.indexOf(':') + 2)]),
    ),
    text: body.join('\r\n\r\n'),
  };
};
const told = ({ id, threadId, at, headers, text, label }: Kept) => ({
  id,
  threadId,
  labelIds: [label],
  internalDate: String(at),
  payload: {
    partId: '',
    mimeType: 'text/plain',
    filename: '',
    headers: Object.entries(headers).map(([name, value]) => ({ name, value })),
    body: { size: Buffer.byteLength(text), data: Buffer.from(text).toString('base64url') },
  },
});

export interface Article {
  readonly title: string;
  readonly body_markdown: string;
}

export async function createWorld(options: Pick<TestWorkerOptions, 'environment'> = {}) {
  const outside = {
    mails: [] as Kept[],
    articles: [] as (Article & { id: number; at: string })[],
    /** What Gmail or dev.to took. */
    sends: 0,
    asked: [] as string[],
    address: '',
    /** What goes wrong with the next write: an answer, or none after it was taken. */
    breaks: null as null | (() => Response) | 'after',
    /** What goes wrong with every read. */
    reads: null as null | ((url: URL) => Response | null),
  };
  let made = 0;
  const reach: typeof fetch = async (input, init) => {
    const request = new Request(input, init);
    const url = new URL(request.url);
    outside.asked.push(`${request.method} ${url.pathname}`);
    const write = (make: () => object) => {
      const { breaks } = outside;
      outside.breaks = null;
      if (typeof breaks === 'function') return breaks();
      outside.sends += 1;
      const answer = make();
      if (breaks === 'after') throw new TypeError('fetch failed');
      return answerWith(answer);
    };
    const read = request.method === 'GET' ? outside.reads?.(url) : null;
    if (read != null) return read;
    if (url.href.startsWith(gmail)) {
      const path = url.href.slice(gmail.length).split('?')[0] ?? '';
      if (path === '/profile') {
        return answerWith({
          emailAddress: outside.address,
          messagesTotal: 1,
          threadsTotal: 1,
          historyId: '1',
        });
      }
      if (path === '/messages/send') {
        const { raw, threadId } = (await request.json()) as { raw: string; threadId?: string };
        return write(() => {
          const { headers, text } = wordsOf(raw);
          return keep({ headers, text, ...(threadId === undefined ? {} : { threadId }) });
        });
      }
      if (path === '/messages') {
        const messages = outside.mails
          .filter(({ label }) => label === 'SENT')
          .map(({ id, threadId }) => ({ id, threadId }));
        return answerWith({ messages, resultSizeEstimate: messages.length });
      }
      if (path.startsWith('/threads/')) {
        const id = path.slice('/threads/'.length);
        return answerWith({
          id,
          messages: outside.mails.filter(({ threadId }) => threadId === id).map(told),
        });
      }
      const mail = outside.mails.find(({ id }) => path === `/messages/${id}`);
      if (mail !== undefined) return answerWith(told(mail));
    }
    if (url.host === 'dev.to' && url.pathname === '/api/articles' && request.method === 'POST') {
      const { article } = (await request.json()) as { article: Article };
      return write(() => {
        const id = publish(article);
        return { id, url: `https://dev.to/codonic/article-${id}` };
      });
    }
    if (url.host === 'dev.to' && url.pathname === '/api/users/me') {
      return answerWith({ id: 1, username: 'codonic', name: 'Codonic', joined_at: 'Jan 1, 2026' });
    }
    if (url.host === 'dev.to' && url.pathname.startsWith('/api/articles/me')) {
      const isFirst = (url.searchParams.get('page') ?? '1') === '1';
      return answerWith(
        (isFirst ? outside.articles : []).map(({ id, title, body_markdown, at }) => ({
          id,
          title,
          body_markdown,
          published: true,
          published_at: at,
          published_timestamp: at,
          url: `https://dev.to/codonic/article-${id}`,
          canonical_url: `https://dev.to/codonic/article-${id}`,
          comments_count: 0,
          public_reactions_count: 0,
          page_views_count: 0,
          tag_list: [],
          user: { username: 'codonic', name: 'Codonic' },
        })),
      );
    }
    throw new Error(`Nobody expected ${request.method} ${url.href}`);
  };
  const app: TestApp = await createTestApp({ outside: reach });

  /** A mail that Gmail has, whoever sent it. */
  function keep(mail: Partial<Kept> & Pick<Kept, 'headers' | 'text'>): Kept {
    made += 1;
    const id = `aa${made}`;
    const kept: Kept = {
      id,
      threadId: id,
      at: app.clock.now().getTime(),
      label: 'SENT',
      ...mail,
      headers: { 'Message-ID': `<${id}@mail.gmail.com>`, ...mail.headers },
    };
    outside.mails.push(kept);
    return kept;
  }
  function publish({ title, body_markdown }: Article): number {
    made += 1;
    outside.articles.push({ id: made, title, body_markdown, at: app.clock.now().toISOString() });
    return made;
  }

  // The stores: every call goes through the adapter's own schema, and the test says what they answer.
  const scripted = new Map<string, ReturnType<typeof checkedCalls>>();
  const answered = new Map<string, unknown>();
  let backups = 0;
  const providerOf = async (connection_id: string | null) =>
    connection_id === null ? undefined : ((await app.find('connections', connection_id))?.provider as string);
  const worker = await createTestWorker(app, options);
  const { ports } = worker.worker.services;
  const { connectors } = ports;
  const { host } = connectors;
  const between: Pick<typeof host, 'read' | 'write'> = {
    async read(orgId, asked) {
      const own = scripted.get(asked.provider);
      if (own === undefined) return host.read(orgId, asked);
      return { answer: await own.read(asked.method, asked.args) } as never;
    },
    async write(orgId, asked) {
      const own = scripted.get((await providerOf(asked.connection_id)) ?? '');
      if (own === undefined) return host.write(orgId, asked);
      // The host keeps an answer with its key, and never asks twice under it.
      if (!answered.has(asked.key)) answered.set(asked.key, await own.write(asked.method, asked.args));
      return { answer: answered.get(asked.key) } as never;
    },
  };
  Object.assign(ports, { connectors: { ...connectors, host: { ...host, ...between } } });
  /** From now on this provider answers what is said here. Answers the calls that were made to it. */
  function script(provider: string, said: Said) {
    const own = checkedCalls(provider, said);
    scripted.set(provider, own);
    return own.calls;
  }

  const places = await createPlaces(app);
  const query = <Row>(asked: RawBuilder<Row>) =>
    app.owner.transaction({ kind: 'job', app: 'app' }, async (trx) => (await asked.execute(trx)).rows);
  const only = async <Row>(asked: RawBuilder<Row>): Promise<Row> => {
    const [row] = await query(asked);
    if (row === undefined) throw new Error('No row is there');
    return row;
  };
  const approval = async (id: string) => (await app.find('approvals', id)) as Record<string, unknown>;
  const stateOf = async (
    table: 'approvals' | 'drafts' | 'tasks' | 'mail_threads' | 'store_experiments',
    id: string,
  ) => (await app.find(table, id))?.state;

  async function reset() {
    Object.assign(outside, { mails: [], articles: [], asked: [], sends: 0, breaks: null, reads: null });
    scripted.clear();
    answered.clear();
    await worker.pool.query('delete from graphile_worker._private_jobs');
  }
  /** A person says yes, and the operation queues the job. */
  async function yes(asked: { status: string }): Promise<string> {
    if (asked.status !== 'pending_approval') throw new Error(JSON.stringify(asked));
    const { id } = (asked as unknown as { approval: { id: string } }).approval;
    await app.approve(id);
    const done = await app.runApproved(id);
    if (done.status !== 'ok') throw new Error(JSON.stringify(done));
    return id;
  }
  /** Puts the job in the queue that the operation asked for, exactly as it asked. */
  async function queued(id: string) {
    const job = app.fakes.jobs.of('send.approved').findLast(({ payload }) => payload.approval_id === id);
    if (job === undefined) throw new Error('No operation queued it');
    const { payload, key, queue } = job;
    await worker.add('send.approved', payload as Record<string, unknown>, {
      ...(key == null ? {} : { key }),
      ...(queue == null ? {} : { queue }),
    });
  }
  async function send(id: string) {
    await queued(id);
    return work();
  }
  const work = async () => (await worker.work()).filter(({ kind }) => kind === 'send.approved');

  /** `running` while the clock moves on: an adapter that calls twice waits for the pace of its provider. */
  async function moving<Result>(running: Promise<Result>): Promise<Result> {
    let isOver = false;
    const over = () => {
      isOver = true;
    };
    running.then(over, over);
    // The clock stands still while a query runs, so that a slow machine does not reach the deadline of a call.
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

  async function mailboxOf(mailbox: { id: string; address: string }) {
    const connection_id = await connectProvider(app, {
      org_id,
      provider: 'gmail',
      credential: { access_token: 'the-access-token', refresh_token: 'the-refresh-token' },
      values: { kind: 'mail', external_id: mailbox.address, external_name: mailbox.address },
    });
    outside.address = mailbox.address;
    await query(sql`update mailboxes set connection_id = ${connection_id} where id = ${mailbox.id}`);
    return connection_id;
  }
  /** A single note that is asked for. */
  async function note(before?: () => Promise<void>) {
    const product = await buildProduct(app.build, { org_id, state: 'planned' });
    const [venue] = await query(sql<{ id: string }>`select id from venues where network = 'email' limit 1`);
    const drafted = await noteDraft(app, product.id, venue?.id ?? (await mailVenue(app)).id);
    await mailboxOf(drafted.mailbox);
    await before?.();
    const asked = await app.as.member.call('outreach.note_send', { draft_version_id: drafted.version.id });
    return { ...drafted, asked };
  }
  /** An answer to what somebody wrote in a thread, that is asked for. */
  async function answer(before?: () => Promise<void>) {
    const product = await buildProduct(app.build, { org_id, state: 'planned' });
    const [venue] = await query(sql<{ id: string }>`select id from venues where network = 'email' limit 1`);
    const venue_id = venue?.id ?? (await mailVenue(app)).id;
    const from = await running(app, product.id);
    const came = await asking(app, product.id, from, { happened_at: app.build.at(-hour) });
    const one = { ...came, ...(await answerDraft(app, product.id, venue_id, came)) };
    await mailboxOf(from.from);
    const stored = await query(
      sql<{ gmail_message_id: string; direction: string; happened_at: Date }>`
        select gmail_message_id, direction, happened_at from mail_messages where thread_id = ${one.thread.id} order by happened_at`,
    );
    for (const { gmail_message_id: id, direction, happened_at } of stored) {
      const isOurs = direction === 'outbound';
      keep({
        id,
        threadId: one.thread.gmail_thread_id,
        at: happened_at.getTime(),
        headers: { To: 'x@y.example', Subject: 'A note' },
        text: isOurs ? 'First' : 'Tell me more',
        label: isOurs ? 'SENT' : 'INBOX',
      });
    }
    await before?.();
    const asked = await app.as.member.call('thread.reply_send', { thread_id: one.thread.id });
    return { ...one, asked };
  }
  /** A text for a place of a network, with an account there that is connected. */
  async function post(
    network: string,
    given: {
      venue?: object;
      draft?: object;
      credential?: Record<string, string>;
      task?: object;
      /** What happens when everything is there and nothing is asked for yet. */
      before?: () => Promise<void>;
    } = {},
  ) {
    const provider = network as 'dev_to';
    made += 1;
    const connection_id = await connectProvider(app, {
      org_id,
      provider,
      credential: given.credential ?? { api_key: 'the-key' },
      values: { external_id: `${network}-${made}` },
    });
    const [known] = await query(
      sql<{ id: string }>`select id from venues where network = ${network} and community is null limit 1`,
    );
    const whole = known ?? (await buildVenue(app.build, { network }));
    // A member has one account on a network, and each test has its own.
    await query(sql`update accounts set owner_id = null where venue_id = ${whole.id}`);
    const place = await buildVenue(app.build, {
      network,
      community: `community-${made}`,
      text_tier: 'draft_ok',
      verify_state: 'verified',
      post_route: 'api',
      reply_route: 'api',
      ...given.venue,
    });
    const account = await places.accountWith({
      venue_id: whole.id,
      connection_id,
      handle: `codonic-${made}`,
    });
    const task = await buildTask(app.build, {
      org_id,
      product_id: places.product.id,
      venue_id: place.id,
      state: 'preparing',
      ...given.task,
    });
    const { draft, version } = await places.text(
      { task_id: task.id, account_id: account.id, ...given.draft },
      { venue_id: place.id, title: `A plain editor ${made}` },
    );
    await given.before?.();
    const asked = await app.as.member.call('approval.request', { draft_version_id: version.id });
    return { place, account, task, draft, version, connection_id, asked };
  }
  /**
   * A backup of the whole database. What it answers puts the database back to it, as a restore does: whatever went
   * out since then is known at the providers alone.
   */
  async function backup(): Promise<() => Promise<void>> {
    backups += 1;
    const kept = `backup_${backups}`;
    const { rows: tables } = await worker.pool.query<{ name: string; columns: string }>(`
      select c.relname as name, string_agg(quote_ident(a.attname), ', ' order by a.attnum) as columns
      from pg_class c join pg_attribute a on a.attrelid = c.oid
      where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p') and not c.relispartition
        and a.attnum > 0 and not a.attisdropped and a.attgenerated = ''
      group by c.relname`);
    // One text for all the tables: a question for each of them takes seconds.
    const copies = tables.map(
      ({ name }) => `create unlogged table ${kept}."${name}" as table public."${name}"`,
    );
    await worker.pool.query([`create schema ${kept}`, ...copies].join(';'));
    return async () => {
      const rows = tables.map(
        ({ name, columns }) => `delete from public."${name}";
          insert into public."${name}" (${columns}) overriding system value select ${columns} from ${kept}."${name}"`,
      );
      await worker.pool.query(
        [
          'begin; set local session_replication_role = replica',
          ...rows,
          'delete from graphile_worker._private_jobs',
          `drop schema ${kept} cascade; commit`,
        ].join(';'),
      );
    };
  }
  const placed = (approval_id: string) =>
    query(sql<Record<string, unknown>>`select * from placements where approval_id = ${approval_id}`);
  const eventsOf = async (...ids: unknown[]) =>
    (await app.events()).filter(({ record_id }) => ids.includes(record_id)).map(({ name }) => name);

  return {
    app,
    worker,
    outside,
    places,
    keep,
    publish,
    script,
    query,
    only,
    approval,
    stateOf,
    reset,
    yes,
    queued,
    send,
    work,
    moving,
    note,
    answer,
    post,
    backup,
    placed,
    eventsOf,
    mailboxOf,
    async close() {
      await worker.close();
      await app.close();
    },
  };
}
export type World = Awaited<ReturnType<typeof createWorld>>;
