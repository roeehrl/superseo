/**
 * The whole way of one change: a person signs in, reads and writes over HTTP, their coding agent does the same
 * over MCP, and the open page hears of both through the stream. Only Google and the mail service are fakes.
 */
import type { AddressInfo } from 'node:net';
import { codonic, people } from '@superseo/api/testing';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { type AuthWorld, createAuthWorld, mainCookie } from '../../src/auth/test/world.ts';
import { createDispatcher, type Dispatcher } from '../../src/hub/index.ts';
import hubPlugin from '../../src/hub/plugin.ts';
import { until } from '../../src/hub/test/parts.ts';
import { silentLog } from '../../src/log.ts';
import mcpPlugin from '../../src/mcp/plugin.ts';
import { mcpOf } from '../../src/mcp/test/app.ts';

let world: AuthWorld;
let dispatcher: Dispatcher;
let base: string;
beforeAll(async () => {
  world = await createAuthWorld({}, [mcpPlugin, hubPlugin]);
  const { app } = world;
  await app.main.http.listen({ host: '127.0.0.1', port: 0 });
  base = `http://127.0.0.1:${(app.main.http.server.address() as AddressInfo).port}`;
  dispatcher = createDispatcher({
    system: app.database.system,
    database: app.database.api,
    redis: app.main.api.redis,
    clock: app.clock,
    log: silentLog,
    consumers: [],
  });
});
afterAll(async () => {
  world.app.main.http.server.closeAllConnections();
  await world.app.close();
});

test('a person and their agent read and write, and the open page hears of both', async () => {
  const { app } = world;
  const browser = world.main();
  await world.withGoogle(browser, { sub: 'dana', email: people.dana.email, hd: 'codonic.dev' });
  expect((await browser.get('/auth/session')).body.data).toMatchObject({
    person: { identity_id: people.dana.identityId },
    org_id: codonic.id,
    role: 'owner',
  });

  const stop = new AbortController();
  const page = await fetch(`${base}/v1/stream`, {
    headers: { cookie: `${mainCookie}=${browser.cookies.get(mainCookie)}` },
    signal: stop.signal,
  });
  expect(page.status).toBe(200);
  let heard = '';
  const reading = (async () => {
    const decoder = new TextDecoder();
    for await (const chunk of page.body ?? []) heard += decoder.decode(chunk, { stream: true });
  })().catch((error: unknown) => {
    if (!stop.signal.aborted) throw error;
  });
  await until(() => heard.includes('event: start'));

  try {
    const byPerson = 'Pad opens a file of two gigabytes.';
    const posted = await browser.post('/v1/fact/propose', {
      input: { product_id: null, statement: byPerson, source: { url: 'https://codonic.dev/pad' } },
      idempotency_key: 'the first fact',
    });
    expect(posted.status).toBe(200);
    const written = posted.body;
    expect(written).toMatchObject({ status: 'ok', data: { statement: byPerson, state: 'proposed' } });
    await dispatcher.drain();
    await until(() => heard.includes(written.data.id));

    const dana = mcpOf(app).agent('operate');
    const read = await dana.use('read', { operation: 'fact.list' });
    expect(read.answer).toMatchObject({ status: 'ok' });
    expect(JSON.stringify(read.answer.data)).toContain(byPerson);
    const byAgent = 'Pad runs on Linux.';
    const told = await dana.use('write', {
      operation: 'fact.propose',
      input: { product_id: null, statement: byAgent, source: { place: 'README.md, line 3' } },
    });
    expect(told.answer).toMatchObject({ status: 'ok', data: { statement: byAgent, state: 'proposed' } });
    await dispatcher.drain();
    await until(() => heard.includes(told.answer.data.id));

    const listed = await browser.get('/v1/fact/list');
    expect(listed.body.data.items.map((fact: { statement: string }) => fact.statement)).toEqual(
      expect.arrayContaining([byPerson, byAgent]),
    );
    const about = [written.data.id, told.answer.data.id];
    const events = (await app.events()).filter(({ record_id: id }) => about.includes(id));
    expect(events.map(({ name }) => name)).toEqual(['fact.propose', 'fact.propose']);
    expect((await app.audit('fact.propose')).map(({ channel }) => channel).sort()).toEqual([
      'app',
      'connector',
    ]);
  } finally {
    stop.abort();
    await reading;
  }
});
