/** The one way in which an approved item leaves: a mail over Gmail and an article over dev.to. Chapter 25 section 6. */
import { codonic, createTestApp, type TestApp } from '@superseo/api/testing';
import { buildMailMessage, buildMailThread } from '@superseo/testing/builders/outreach';
import { buildTask } from '@superseo/testing/builders/plans';
import { buildProduct } from '@superseo/testing/builders/product';
import { type RawBuilder, sql } from 'kysely';
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest';
import { z } from 'zod';
import { createPlaces, type Places } from '../../api/test/routes/main/approval/world.ts';
import { mailVenue, noteDraft, started } from '../../api/test/routes/main/outreach/world.ts';
import { defineJob } from '../src/define.ts';
import { type Carrier, type Left, leave, mailCarrier, recordSent } from '../src/sending/index.ts';
import { connectProvider, createTestWorker, type TestWorker } from '../src/testing.ts';

const org_id = codonic.id;
const minute = 60_000;
const gmail = 'https://gmail.googleapis.com/gmail/v1/users/me';
const answerWith = (json: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(json), { status, headers: { 'content-type': 'application/json', ...headers } });

interface Kept {
  readonly id: string;
  readonly threadId: string;
  readonly at: number;
  readonly headers: Record<string, string>;
  readonly text: string;
  readonly label: 'SENT' | 'INBOX';
}
/** A Gmail that keeps what is sent, and an article on dev.to. `breaks` says what goes wrong with the next write. */
const outside = {
  mails: [] as Kept[],
  articles: [] as { title: string; text: string; at: number }[],
  sends: 0,
  address: '',
  breaks: null as null | (() => Response) | 'after',
};
let nextMail = 0;
const wordsOf = (raw: string) => {
  const mail = Buffer.from(raw, 'base64url').toString();
  const [head = '', ...body] = mail.split('\r\n\r\n');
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
const reach: typeof fetch = async (input, init) => {
  const request = new Request(input, init);
  const url = new URL(request.url);
  const write = async (made: () => object) => {
    const { breaks } = outside;
    outside.breaks = null;
    if (typeof breaks === 'function') return breaks();
    outside.sends += 1;
    const answer = made();
    if (breaks === 'after') throw new TypeError('fetch failed');
    return answerWith(answer);
  };
  if (url.href.startsWith(gmail)) {
    const path = url.href.slice(gmail.length).split('?')[0] ?? '';
    // The host looks at a connection that failed before it uses it again.
    if (path === '/profile') {
      return answerWith({ emailAddress: outside.address, messagesTotal: 1, threadsTotal: 1, historyId: '1' });
    }
    if (path === '/messages/send') {
      const { raw, threadId } = (await request.json()) as { raw: string; threadId?: string };
      return write(() => {
        nextMail += 1;
        const id = `aa${nextMail}`;
        const { headers, text } = wordsOf(raw);
        const kept = {
          id,
          threadId: threadId ?? id,
          at: app.clock.now().getTime(),
          headers: { ...headers, 'Message-ID': `<${id}@mail.gmail.com>` },
          text,
          label: 'SENT' as const,
        };
        outside.mails.push(kept);
        return { id, threadId: kept.threadId };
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
      return answerWith({ id, messages: outside.mails.filter(({ threadId }) => threadId === id).map(told) });
    }
    const mail = outside.mails.find(({ id }) => path === `/messages/${id}`);
    if (mail !== undefined) return answerWith(told(mail));
  }
  if (url.host === 'dev.to' && url.pathname === '/api/articles' && request.method === 'POST') {
    const { article } = (await request.json()) as { article: { title: string; body_markdown: string } };
    return write(() => {
      outside.articles.push({
        title: article.title,
        text: article.body_markdown,
        at: app.clock.now().getTime(),
      });
      const id = outside.articles.length;
      return { id, url: `https://dev.to/codonic/article-${id}` };
    });
  }
  throw new Error(`Nobody expected ${request.method} ${url.href}`);
};

let app: TestApp;
let worker: TestWorker;
let places: Places;
let left: Left | undefined;
let carrier: Carrier<never, never>;
/** A unit's `send.approved` in small: the carrier of the operation, and `leave`. */
const sender = defineJob({
  kind: 'send.approved',
  payload: z.object({ org_id: z.uuid(), approval_id: z.uuid() }),
  async run(ctx, item) {
    const end = await leave(ctx, item, carrier);
    if ('later' in end) return end;
    left = end;
    return undefined;
  },
});
let synced: unknown[] = [];
/** A mail.sync stub so the test's fake outside is not hit when the sender asks to read a thread. */
const syncStub = defineJob({
  kind: 'mail.sync',
  payload: z.object({ org_id: z.uuid(), mailbox_id: z.uuid() }),
  async run(_ctx, payload) {
    synced.push({ payload });
    return undefined;
  },
});
beforeAll(async () => {
  app = await createTestApp({ outside: reach });
  worker = await createTestWorker(app, { jobs: [sender, syncStub] });
  places = await createPlaces(app);
});
afterAll(async () => {
  await worker.close();
  await app.close();
});
beforeEach(async () => {
  Object.assign(outside, { mails: [], articles: [], sends: 0, breaks: null });
  left = undefined;
  synced = [];
  await worker.pool.query('delete from graphile_worker._private_jobs');
});
const query = <Row>(asked: RawBuilder<Row>) =>
  app.owner.transaction({ kind: 'job', app: 'app' }, async (trx) => (await asked.execute(trx)).rows);
/** Runs what is due and answers the ends of the sender alone. */
const work = async () => (await worker.work()).filter(({ kind }) => kind === 'send.approved');
const send = async (approval_id: string) => {
  await worker.add('send.approved', { org_id, approval_id }, { key: `send.approved:${approval_id}` });
  return work();
};
const approval = async (id: string) => (await app.find('approvals', id)) as Record<string, unknown>;

interface Message {
  readonly id: string;
  readonly lead_id: string;
  readonly lead_person_id: string;
  readonly to: string;
}
/** A mail that Dana said yes to. */
async function note(given: { inThread?: boolean } = {}) {
  const product = await buildProduct(app.build, { org_id, state: 'planned' });
  const venue = await query(sql<{ id: string }>`select id from venues where network = 'email' limit 1`);
  const made = await noteDraft(app, product.id, venue[0]?.id ?? (await mailVenue(app)).id);
  const connection_id = await connectProvider(app, {
    org_id,
    provider: 'gmail',
    credential: { access_token: 'the-access-token', refresh_token: 'the-refresh-token' },
    values: { kind: 'mail', external_id: made.mailbox.address, external_name: made.mailbox.address },
  });
  outside.address = made.mailbox.address;
  await query(sql`update mailboxes set connection_id = ${connection_id}, header_unsubscribe = true
    where id = ${made.mailbox.id}`);
  let thread_id: string | null = null;
  if (given.inThread) {
    nextMail += 1;
    const gmail_thread_id = `bb${nextMail}`;
    const { mailbox, lead, person } = made;
    const thread = await buildMailThread(app.build, {
      org_id,
      mailbox_id: mailbox.id,
      lead_id: lead.id,
      lead_person_id: person.id,
      gmail_thread_id,
    });
    thread_id = thread.id;
    const headers = { 'message-id': `<${gmail_thread_id}@mail.gmail.com>` };
    await buildMailMessage(app.build, {
      org_id,
      thread_id,
      gmail_message_id: gmail_thread_id,
      direction: 'outbound',
      headers: JSON.stringify(headers) as never,
      happened_at: app.build.at(-minute),
    });
    outside.mails.push({
      id: gmail_thread_id,
      threadId: gmail_thread_id,
      at: app.clock.now().getTime() - minute,
      headers: { 'Message-ID': headers['message-id'], To: 'somebody@else.example', Subject: 'First' },
      text: 'First',
      label: 'SENT',
    });
    await query(sql`update drafts set mail_thread_id = ${thread_id} where id = ${made.draft.id}`);
  }
  const asked = await app.as.member.call('outreach.note_send', { draft_version_id: made.version.id });
  if (asked.status !== 'pending_approval') throw new Error(JSON.stringify(asked));
  await app.approve(asked.approval.id);
  expect(await app.runApproved(asked.approval.id)).toMatchObject({ status: 'ok' });
  const { lead, person, mailbox, draft } = made;
  carrier = mailCarrier({
    read: async (_ctx, { payload }) => {
      const {
        to,
        subject,
        body,
        person: human,
      } = payload as {
        to: string;
        subject: string;
        body: string;
        person: { name: string };
      };
      return {
        mailbox_id: mailbox.id,
        to: { name: human.name, address: to },
        subject,
        body,
        thread_id,
        lead_id: lead.id,
        lead_person_id: person.id,
      };
    },
  }) as never;
  return { ...made, thread_id, id: asked.approval.id, draft_id: draft.id };
}

describe('a mail', () => {
  test('leaves once, and is written down with its thread, its text and its person', async () => {
    const { id, person, lead, mailbox, draft_id } = await note();
    expect(await send(id)).toMatchObject([{ outcome: 'done' }]);
    expect(left).toEqual({ end: 'sent' });
    expect(await send(id)).toMatchObject([{ outcome: 'done' }]);
    expect(outside.sends).toBe(1);
    const [mail] = outside.mails;
    expect(mail?.headers).toMatchObject({
      Subject: 'A question',
      'List-Unsubscribe': expect.stringMatching(/^<https:\/\/api\.superseo\.example\/u\/[\w-]{32}>$/),
      'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
    });
    expect(await approval(id)).toMatchObject({ state: 'used', sends_done: 1, sending_since: null });
    expect((await app.find('drafts', draft_id))?.state).toBe('sent');
    const [stored] = await query(
      sql<
        Record<string, unknown>
      >`select m.*, t.state as thread_state, t.gmail_thread_id, t.lead_person_id, f.r2_key,
          f.state as file_state, f.size_bytes
        from mail_messages m join mail_threads t on t.id = m.thread_id join files f on f.id = m.body_file_id
        where t.mailbox_id = ${mailbox.id}`,
    );
    expect(stored).toMatchObject({
      direction: 'outbound',
      from_address: mailbox.address,
      gmail_message_id: mail?.id,
      headers: { 'message-id': mail?.headers['Message-ID'] },
      thread_state: 'awaiting_reply',
      gmail_thread_id: mail?.threadId,
      lead_person_id: person.id,
      file_state: 'ready',
    });
    expect(await app.fakes.files.files.head(String(stored?.r2_key))).toMatchObject({
      size_bytes: Number(stored?.size_bytes),
    });
    expect((await app.find('lead_people', person.id))?.last_written_at).toEqual(app.clock.now());
    const lines = await query(sql`select kind from lead_events where lead_id = ${lead.id}`);
    expect(lines).toEqual([{ kind: 'message_sent' }]);
    const names = (await app.events()).map(({ name }) => name);
    expect(names).toEqual(expect.arrayContaining(['thread.opened', 'approval.used']));
  });

  test('that was cut after it left is found at Gmail, and not sent again', async () => {
    const { id } = await note();
    outside.breaks = 'after';
    const [end] = await send(id);
    // Nobody heard the answer. It is asked for again after a while.
    expect(end).toMatchObject({ outcome: 'waits' });
    expect(outside.sends).toBe(1);
    // By now somebody holds everything that leaves, and it has left all the same.
    await app.as.owner.ok('org.outbound_pause', { reason: 'A look' } as never);
    app.clock.advance(10 * minute);
    expect(await work()).toMatchObject([{ outcome: 'waits' }]);
    expect(await approval(id)).toMatchObject({ state: 'approved' });
    await app.as.owner.ok('org.outbound_resume', {} as never);
    app.clock.advance(10 * minute);
    expect(await send(id)).toMatchObject([{ outcome: 'done' }]);
    expect(outside.sends).toBe(1);
    expect(await approval(id)).toMatchObject({ state: 'used' });
    expect(await query(sql`select id from mail_messages where body_file_id = ${id}`)).toHaveLength(1);
  });

  test('that was cut after the answer of Gmail is written down from the answer', async () => {
    const { id } = await note();
    const { record } = carrier;
    carrier = {
      ...carrier,
      record: async () => {
        throw new Error('The worker stopped');
      },
    } as never;
    expect(await send(id)).toMatchObject([{ outcome: 'tried_again' }]);
    expect(await approval(id)).toMatchObject({ state: 'approved', sending_since: app.clock.now() });
    app.clock.advance(2 * minute);
    carrier = { ...carrier, record };
    expect(await work()).toMatchObject([{ outcome: 'done' }]);
    expect(outside.sends).toBe(1);
    expect(await approval(id)).toMatchObject({ state: 'used' });
  });

  test('goes on in its thread, and waits when they wrote there', async () => {
    const { id, thread_id, mailbox } = await note({ inThread: true });
    const [first] = outside.mails;
    outside.mails.push({
      id: 'cc1',
      threadId: first?.threadId ?? '',
      at: app.clock.now().getTime(),
      headers: { 'Message-ID': '<theirs@lead.example>', From: 'mia@lead.example' },
      text: 'Not now',
      label: 'INBOX',
    });
    expect(await send(id)).toMatchObject([
      { outcome: 'waits', next: new Date(app.clock.now().getTime() + 2 * minute) },
    ]);
    expect(outside.sends).toBe(0);
    expect(synced).toMatchObject([{ payload: { org_id, mailbox_id: mailbox.id } }]);
    expect(await approval(id)).toMatchObject({ state: 'approved', sending_since: null });

    outside.mails.pop();
    await worker.pool.query('delete from graphile_worker._private_jobs');
    await send(id);
    const sent = outside.mails.at(-1);
    expect(sent).toMatchObject({
      threadId: first?.threadId,
      headers: { 'In-Reply-To': first?.headers['Message-ID'], References: first?.headers['Message-ID'] },
    });
    expect(await query(sql`select id from mail_messages where thread_id = ${thread_id}`)).toHaveLength(2);
  });

  test('waits for a limit of Gmail without using a try, and is asked again', async () => {
    const { id } = await note();
    const limited = { error: { code: 429, message: 'Slow down', errors: [{ reason: 'rateLimitExceeded' }] } };
    outside.breaks = () => answerWith(limited, 429, { 'retry-after': '300' });
    expect(await send(id)).toMatchObject([{ outcome: 'waits' }]);
    expect(await approval(id)).toMatchObject({ state: 'approved', sending_since: null });
    app.clock.advance(20 * minute);
    await send(id);
    expect(left).toEqual({ end: 'sent' });
  });

  test('is not written to a person who is on the do-not-contact list by now', async () => {
    const { id, person } = await note();
    await app.as.member.ok('suppression.add', {
      kind: 'address',
      value: person.email,
      reason: 'by_hand',
    } as never);
    await send(id);
    expect(left).toMatchObject({ end: expect.stringMatching(/skip|never/) });
    expect(outside.sends).toBe(0);
    expect(await approval(id)).toMatchObject({ state: 'cancelled' });
  });
});

test('each message of a sequence leaves once under the one approval of all', async () => {
  const product = await buildProduct(app.build, { org_id, state: 'planned' });
  const { id: sequence_id, approval_id, mailbox } = await started(app, product.id);
  const connection_id = await connectProvider(app, {
    org_id,
    provider: 'gmail',
    credential: { access_token: 'the-access-token', refresh_token: 'the-refresh-token' },
    values: { kind: 'mail', external_id: mailbox.address },
  });
  outside.address = mailbox.address;
  await query(sql`update mailboxes set connection_id = ${connection_id} where id = ${mailbox.id}`);
  const planned = await query(sql<Message>`
    select m.id, e.lead_id, e.lead_person_id, h.email::text as to from sequence_messages m
      join sequence_enrollments e on e.id = m.enrollment_id join lead_people h on h.id = e.lead_person_id
    where m.sequence_id = ${sequence_id} and m.position = 1 order by m.id`);
  const { payload, use_by, leaves_at } = await approval(approval_id);
  const first = [leaves_at as Date, app.clock.now()].sort((a, b) => b.getTime() - a.getTime())[0] as Date;
  expect(first < (use_by as Date)).toBe(true);
  app.clock.advance(first.getTime() - app.clock.now().getTime());
  const listed = (payload as { messages: (Record<string, unknown> & { to: string })[] }).messages;
  const ends: Left[] = [];
  const results: string[] = [];
  const messages = await createTestWorker(app, {
    jobs: [
      defineJob({
        kind: 'send.sequence_message',
        payload: z.object({ org_id: z.uuid(), message_id: z.uuid(), to: z.string().optional() }),
        async run(ctx, { message_id, to }) {
          const message = planned.find(({ id }) => id === message_id);
          const approved = listed.find((one) => JSON.stringify(one).includes(message?.to ?? '-'));
          if (message === undefined || approved === undefined) throw new Error('No such message');
          const own = mailCarrier({
            read: async () => ({
              mailbox_id: mailbox.id,
              to: { name: '', address: message.to },
              subject: String(approved.subject),
              body: String(approved.body),
              thread_id: null,
              lead_id: message.lead_id,
              lead_person_id: message.lead_person_id,
              sequence_id,
              sequence_message_id: message_id,
            }),
          });
          const given = to === undefined ? approved : { ...approved, body: 'Something else' };
          const end = await leave(
            ctx,
            { org_id, approval_id, message: { id: message_id, payload: given as never, to: message.to } },
            own,
          );
          if ('later' in end) return end;
          ends.push(end);
          return undefined;
        },
      }),
    ],
  });
  try {
    const run = async (message_id: string, more = {}) => {
      await messages.add('send.sequence_message', { org_id, message_id, ...more });
      results.push(
        ...(await messages.work())
          .filter(({ kind }) => kind === 'send.sequence_message')
          .map(({ outcome }) => outcome),
      );
    };
    const [one, two] = planned;
    if (one === undefined || two === undefined) throw new Error('It has two people');
    await run(one.id);
    await run(one.id);
    // A message whose hash differs from the approved sequence payload voids the approval and stops further sends.
    await run(two.id, { to: 'x' });
    expect(ends.pop()).toMatchObject({ end: 'never', reason: 'What would be sent is not what was approved' });
    expect(await approval(approval_id)).toMatchObject({ state: 'void' });
    await run(two.id);
    expect({ results, ends }).toEqual({
      results: ['done', 'done', 'done', 'done'],
      ends: [{ end: 'sent' }, { end: 'sent' }, { end: 'never', reason: 'Its approval is void' }],
    });
    expect(outside.sends).toBe(1);
    expect(
      await query(sql`select sequence_message_id as id from mail_messages m join mail_threads t on t.id = m.thread_id
        where t.sequence_id = ${sequence_id} order by 1`),
    ).toEqual([{ id: one.id }]);
  } finally {
    await messages.close();
  }
});

describe('a post through an API', () => {
  /** An approved text for a place, whose task waits for its send. */
  async function post() {
    nextMail += 1;
    const connection_id = await connectProvider(app, {
      org_id,
      provider: 'dev_to',
      credential: { api_key: 'the-key' },
      values: { external_id: String(nextMail) },
    });
    const task = await buildTask(app.build, {
      org_id,
      product_id: places.product.id,
      venue_id: places.place.id,
      state: 'preparing',
    });
    // The pace of a place lets one post out in some days, and each test has a place of its own.
    const place = await places.placeWith();
    const { version, answer } = await (async () => {
      const made = await places.text({ task_id: task.id }, { venue_id: place.id });
      const answer = await app.agent.operate.call('approval.request', { draft_version_id: made.version.id });
      return { ...made, answer };
    })();
    if (answer.status !== 'pending_approval') throw new Error(JSON.stringify(answer));
    await app.approve(answer.approval.id);
    expect(await app.runApproved(answer.approval.id)).toMatchObject({ status: 'ok' });
    carrier = {
      prepare: async (_ctx: never, { payload }: { payload: unknown }) => payload as never,
      send: async ({ write }, { title, text }: { title: string; text: string }) =>
        (await write({
          connection_id,
          method: 'send_article',
          args: { title: title ?? 'A title', body_markdown: text, ai_disclosure: 'some_ai' },
        })) as never,
      record: async (ctx, row, { url, ref }: { url: string; ref: string }) =>
        void (await recordSent(ctx, row, { url, provider_ref: ref })),
    } satisfies Carrier<{ title: string; text: string }, never> as never;
    await query(sql`update tasks set state = 'sending', queue_group = null where id = ${task.id}`);
    return { id: answer.approval.id, task_id: task.id, version, place };
  }

  test('is a placement, and its task is done', async () => {
    const { id, task_id, version, place } = await post();
    await send(id);
    expect(left).toEqual({ end: 'sent' });
    const placements = await query(
      sql<Record<string, unknown>>`select * from placements where approval_id = ${id}`,
    );
    expect(placements).toMatchObject([
      {
        url: 'https://dev.to/codonic/article-1',
        provider_ref: '1',
        route: 'api',
        state: 'recorded',
        task_id,
        venue_id: place.id,
        draft_version_id: version.id,
        posted_by_kind: 'platform',
        next_check_at: new Date(app.clock.now().getTime() + 10 * minute),
      },
    ]);
    expect((await app.find('tasks', task_id))?.state).toBe('done');
    const events = (await app.events()).filter(({ record_id }) =>
      [id, task_id, placements[0]?.id].includes(record_id),
    );
    expect(events.map(({ name }) => name)).toEqual(
      expect.arrayContaining(['approval.used', 'placement.recorded', 'task.done']),
    );
  });

  test('that the provider refuses for good goes back to a person with its words', async () => {
    const { id, task_id } = await post();
    outside.breaks = () => answerWith({ error: 'Title is not nice', status: 422 }, 422);
    await send(id);
    expect(left).toMatchObject({ end: 'refused', reason: expect.stringContaining('Title is not nice') });
    expect(await approval(id)).toMatchObject({
      state: 'approved',
      sending_since: null,
      refused_reason: expect.stringContaining('Title is not nice'),
    });
    expect(await app.find('tasks', task_id)).toMatchObject({ state: 'needs_person', queue_group: 'unblock' });
    // The person asks for it once more, and it leaves.
    await app.as.member.ok('placement.send_retry', { approval_id: id } as never);
    await send(id);
    expect(left).toEqual({ end: 'sent' });
    expect((await app.find('tasks', task_id))?.state).toBe('done');
  });

  test('is void when what would be sent is not what was approved', async () => {
    const { id, version } = await post();
    await query(sql`update drafts set title = 'Another title' where id = ${version.draft_id}`);
    await send(id);
    expect(left).toMatchObject({ end: 'never' });
    expect(await approval(id)).toMatchObject({ state: 'void' });
    expect(outside.sends).toBe(0);
  });

  test('waits while everything that leaves is paused', async () => {
    const { id } = await post();
    await app.as.owner.ok('org.outbound_pause', { reason: 'A look' } as never);
    expect(await send(id)).toMatchObject([{ outcome: 'waits' }]);
    expect(outside.sends).toBe(0);
    await app.as.owner.ok('org.outbound_resume', {} as never);
  });

  test('that was begun, may not go again and cannot be looked up waits for a person', async () => {
    const { id, task_id } = await post();
    outside.breaks = 'after';
    expect(await send(id)).toMatchObject([{ outcome: 'waits' }]);
    await query(sql`update approvals set use_by = ${app.clock.now()} where id = ${id}`);
    await send(id);
    expect(left).toMatchObject({ end: 'unknown', reason: expect.stringContaining('Look there first') });
    expect(await app.find('tasks', task_id)).toMatchObject({ state: 'needs_person', queue_group: 'unblock' });
    expect(outside.sends).toBe(1);
  });
});
