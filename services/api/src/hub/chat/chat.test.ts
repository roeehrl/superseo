/** `GET /v1/chat-runs/:id/stream` over a real connection: the answer of a chat while it is written. */
import type { AddressInfo } from 'node:net';
import { codonic, createTestApp, people, type TestApp } from '@superseo/api/testing';
import { sessionOf } from '@superseo/testing/world';
import { Redis } from 'ioredis';
import { afterAll, afterEach, beforeAll, expect, test } from 'vitest';
import { createRates } from '../../adapters/rates.ts';
import { sessionCookie } from '../../server/security.ts';
import { someId, until } from '../test/parts.ts';
import plugin from './plugin.ts';
import { announceChatText, type ChatPart } from './text.ts';

let app: TestApp;
let base = '';
const counting = new Redis('redis://127.0.0.1:6379/0', { keyPrefix: `${someId()}:`, lazyConnect: true });
beforeAll(async () => {
  app = await createTestApp({
    plugins: [plugin],
    ports: {
      rates: { take: (limit, who) => createRates({ redis: counting, clock: app.clock }).take(limit, who) },
    },
  });
  await app.main.http.listen({ host: '127.0.0.1', port: 0 });
  base = `http://127.0.0.1:${(app.main.http.server.address() as AddressInfo).port}`;
});
afterAll(async () => {
  app.main.http.server.closeAllConnections();
  await app.close();
  counting.disconnect();
});

interface Reading {
  readonly status: number;
  readonly type: string;
  readonly text: () => string;
  readonly ended: () => boolean;
  close(): Promise<void>;
}
const opened: Reading[] = [];
afterEach(async () => {
  for (const one of opened.splice(0)) await one.close();
  await until(() => app.clock.waiting === 0);
});
async function open(runId: string, identityId: string | null = people.dana.identityId): Promise<Reading> {
  const stop = new AbortController();
  const response = await fetch(`${base}/v1/chat-runs/${runId}/stream`, {
    headers: identityId === null ? {} : { cookie: `${sessionCookie('main')}=${sessionOf(identityId)}` },
    signal: stop.signal,
  });
  let text = '';
  let over = false;
  const reading = (async () => {
    const decoder = new TextDecoder();
    try {
      for await (const chunk of response.body ?? []) text += decoder.decode(chunk, { stream: true });
    } catch (error) {
      if (!stop.signal.aborted) throw error;
    } finally {
      over = true;
    }
  })();
  const one: Reading = {
    status: response.status,
    type: response.headers.get('content-type') ?? '',
    // Without the comments, which only say that the connection stands.
    text: () => text.replaceAll(': here\n\n', ''),
    ended: () => over,
    async close() {
      stop.abort();
      await reading;
    },
  };
  opened.push(one);
  return one;
}

async function chatRun({ shared = false, finished = false } = {}): Promise<string> {
  const thread = await app.build.row('chat_threads', {
    org_id: codonic.id,
    owner_identity_id: people.dana.identityId,
    is_shared: shared,
    agent_type: 'orchestrator',
  });
  const run = await app.build.row('runs', {
    org_id: codonic.id,
    agent_type: 'orchestrator',
    trigger: 'person',
    trigger_detail: JSON.stringify({ thread_id: thread.id }),
    state: finished ? 'done' : 'running',
    finished_at: finished ? app.clock.now() : null,
    budget_micros: 250_000,
    max_steps: 30,
  });
  return run.id;
}
const say = (runId: string, part: ChatPart) => announceChatText(app.main.api.redis, codonic.id, runId, part);
const event = (name: string, data: object = {}) => `event: ${name}\ndata: ${JSON.stringify(data)}\n\n`;

test('it sends what was written before, then every part as it comes, and ends with the answer', async () => {
  const runId = await chatRun();
  await say(runId, { type: 'text', text: 'Let me ' });
  const stream = await open(runId);
  expect(stream.status).toBe(200);
  expect(stream.type).toBe('text/event-stream; charset=utf-8');
  const first = event('text', { text: 'Let me ' });
  await until(() => stream.text() === first);
  await say(runId, { type: 'restart' });
  await say(runId, { type: 'text', text: 'Three\ntasks' });
  const all = first + event('restart') + event('text', { text: 'Three\ntasks' });
  await until(() => stream.text() === all);
  // A page that lost its connection begins again at the first word.
  const again = await open(runId);
  await until(() => again.text() === all);
  await say(runId, { type: 'done' });
  await until(() => stream.ended() && again.ended());
  expect(stream.text()).toBe(all + event('done'));
  expect(again.text()).toBe(all + event('done'));
});

test('it ends where the run has ended without a word about it', async () => {
  const over = await open(await chatRun({ finished: true }));
  await until(() => over.ended());
  expect(over.text()).toBe(event('done'));

  const runId = await chatRun();
  const lost = await open(runId);
  await until(() => app.clock.waiting > 0);
  await app.database.owner.transaction({ kind: 'job', app: 'admin' }, (trx) =>
    trx
      .updateTable('runs')
      .set({ state: 'failed', finished_at: app.clock.now() })
      .where('id', '=', runId)
      .execute(),
  );
  await app.clock.advance(15_000);
  await until(() => lost.ended());
  expect(lost.text()).toMatch(/event: done/);
});

test('it is for those who may read the thread, and for nobody else', async () => {
  const runId = await chatRun();
  await say(runId, { type: 'text', text: 'Private' });
  expect((await open(runId, null)).status).toBe(401);
  for (const reader of [people.sam, people.ravi]) {
    const refused = await open(runId, reader.identityId);
    await until(() => refused.ended());
    expect(refused.status).toBe(404);
    expect(refused.text()).not.toContain('Private');
  }
  expect((await open(someId())).status).toBe(404);
  expect((await open('no-id')).status).toBe(404);
  const shared = await chatRun({ shared: true });
  await say(shared, { type: 'text', text: 'For all' });
  const read = await open(shared, people.sam.identityId);
  await until(() => read.text().includes('For all'));
});
