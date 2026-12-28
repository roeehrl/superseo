/** `sample.answer`: one run of a round, from the canary to what it leaves. Chapter 10 sections 4.2 and 4.3. */
import { createTestApp, type TestApp } from '@superseo/api/testing';
import { buildBudget } from '@superseo/testing/builders/knowledge_agents';
import { sql } from 'kysely';
import { afterAll, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';
import type { AskedAnswer, Question, ThroughApi, ThroughBrowser } from '../src/sampling/engine.ts';
import perplexityAdapter from '../src/sampling/engines/perplexity.ts';
import { connectProvider, createTestWorker, scriptBrowser, type TestWorker } from '../src/testing.ts';
import {
  buildPlaces,
  type Engine,
  engineBrowser,
  hourMs,
  org_id,
  query,
  readerSays,
  released,
  roundsOf,
  runsOf,
  type Says,
  type SetAsked,
  stillSignedIn,
  workUntil,
} from './sampling_round/world.ts';

// A round of the test has hours of its own clock in it, and each of its sessions some turns of the queue.
const { ask: askPerplexity } = perplexityAdapter;
vi.setConfig({ testTimeout: 60_000, hookTimeout: 120_000 });
let app: TestApp;
let worker: TestWorker;
let venues: Readonly<Record<Engine, string>>;
let apiHandler: ((body: { input: string; tools?: unknown }) => Response | Promise<Response>) | null = null;
const apiOutside: typeof fetch = async (input, init) => {
  const request = new Request(input, init);
  if (request.url === 'https://api.openai.com/v1/responses' && apiHandler !== null) {
    return apiHandler((await request.json()) as { input: string; tools?: unknown });
  }
  return new Response(JSON.stringify({ error: { message: 'unscripted' } }), { status: 500 });
};
beforeAll(async () => {
  app = await createTestApp({ outside: apiOutside });
  worker = await createTestWorker(app);
  venues = await buildPlaces(app);
});
afterAll(async () => {
  await worker.close();
  await app.close();
});
beforeEach(async () => {
  await worker.pool.query('delete from graphile_worker._private_jobs');
  await query(app, sql`delete from budgets`);
  await query(app, sql`delete from annotations`);
  await query(
    app,
    sql`delete from browser_sessions where state in ('queued', 'starting', 'running', 'handoff', 'closing')`,
  );
  await query(app, sql`update accounts set removed_at = ${app.clock.now()} where org_id = ${org_id}`);
  readerSays(app);
  // What an engine did for another test is not of this hour. All the tests end inside the months that have a partition.
  app.clock.advance(24 * hourMs);
});

const cited = [
  { url: 'https://site.example/guide', title: 'How to check a plan set' },
  { url: 'https://www.g2.com/categories/plan-check', title: 'Plan check software' },
];
const good: Says = { text: ['Plancheck and Sheetwise do that.'], cited };

/** A round that is open, with its engines answering. The reader and the close are not worked here. */
async function open(asked: SetAsked, says: (prompt: string, engine: Engine) => Says, canary?: Says) {
  const world = await released(app, venues, asked);
  const engine = engineBrowser(says, canary);
  const browser = scriptBrowser(app, engine.show);
  await worker.add('sample.round_plan', {
    org_id,
    product_id: world.product.id,
    prompt_set_id: world.set.id,
  });
  const go = (hours: number) => workUntil(app, worker, browser, hours * hourMs, ['sample.answer']);
  return {
    ...world,
    engine,
    browser,
    go,
    runs: () => runsOf(app, world.product.id),
    round: async () => (await roundsOf(app, world.product.id))[0],
  };
}

describe('a run that is answered', () => {
  test('asks the canary first, then the prompt in a new conversation, and keeps all of the answer', async () => {
    const world = await open({}, () => good);
    await world.go(0);
    const [run, ...others] = await world.runs();
    expect(others).toEqual([]);
    expect(run).toMatchObject({
      state: 'ok',
      failed_reason: null,
      searched: 'yes',
      in_headline: true,
      setting: { country: 'US', language: 'en', signed_in: true, model: 'Model A', place: 'cloud' },
      adapter_version: 'chatgpt-web-1',
      fanout_queries: [],
    });
    const text = (await app.find('prompts', world.prompt_ids[0] ?? ''))?.text;
    expect(world.engine.asked).toEqual(['What is 12 times 12?', text]);
    expect(world.browser.opened).toEqual([
      'https://chatgpt.com/?temporary-chat=true',
      'https://chatgpt.com/?temporary-chat=true',
    ]);
    expect(run?.asked_at).toEqual(run?.sampled_at);
    for (const key of [run?.raw, run?.tree_key, run?.screenshot_key]) {
      expect(await app.fakes.files.files.head(String(key)), String(key)).not.toBeNull();
    }
    const cites = await query(
      app,
      sql`select position, url, host, title from answer_citations where sample_id = ${run?.id} order by position`,
    );
    // What stands beside the answer without being pointed to is no citation.
    expect(cites).toEqual([
      { position: 1, url: cited[0]?.url, host: 'site.example', title: cited[0]?.title },
      { position: 2, url: cited[1]?.url, host: 'www.g2.com', title: cited[1]?.title },
    ]);
    const session = await app.find('browser_sessions', String(run?.browser_session_id));
    expect(session).toMatchObject({ account_id: world.account_ids[0], state: 'finished' });
    expect(await world.round()).toMatchObject({ read: 1, failed: 0 });

    // The same job again asks nothing.
    const before = world.engine.asked.length;
    await worker.add('sample.answer', {
      org_id,
      round_id: run?.round_id,
      prompt_id: run?.prompt_id,
      sample_id: run?.id,
    });
    await worker.work();
    expect(world.engine.asked).toHaveLength(before);
    expect(await world.runs()).toMatchObject([{ id: run?.id, state: 'ok' }]);
  });

  test('has its answer read, and the round closed after its last run', async () => {
    const world = await open({}, () => good);
    await world.go(0);
    expect(await world.runs()).toMatchObject([{ reader_version: 'answer-reader-1', named: false }]);
    expect(await world.round()).toMatchObject({ state: 'closed', read: 1 });
  });

  test('keeps the pace, and asks the canary once a round', async () => {
    const world = await open({ engines: ['perplexity'], prompts: 25 }, () => good);
    await world.go(3);
    const runs = await world.runs();
    expect(runs.map(({ state }) => state)).toEqual(Array(25).fill('ok'));
    expect(world.engine.asked.filter((text) => text.startsWith('What is 12'))).toHaveLength(1);
    const at = runs.map(({ sampled_at }) => sampled_at.getTime());
    for (const from of at)
      expect(at.filter((one) => one >= from && one < from + hourMs).length).toBeLessThanOrEqual(20);
    expect(await world.round()).toMatchObject({ planned: 25, read: 25 });
  });

  test('a results page is asked by its address, and one without an overview names nobody', async () => {
    const world = await open({ engines: ['ai_overviews'] }, () => ({ text: [] }), { text: [] });
    await world.go(0);
    expect(await world.runs()).toMatchObject([
      { state: 'ok', searched: 'unknown', screenshot_key: expect.any(String) },
    ]);
    expect(world.browser.typed).toEqual([]);
  });

  test('a model that is new since the last round leaves a mark on the engine', async () => {
    const first = await open({}, () => good);
    await first.go(0);
    expect(await query(app, sql`select * from annotations`)).toEqual([]);
    app.clock.advance(7 * 24 * hourMs);
    await query(app, sql`update accounts set removed_at = ${app.clock.now()} where org_id = ${org_id}`);
    const next = await open({}, () => ({ ...good, model: 'Model B' }), { text: ['144'], model: 'Model B' });
    await next.go(0);
    expect(await query(app, sql`select org_id, product_id, kind, subject from annotations`)).toEqual([
      { org_id, product_id: null, kind: 'engine_release', subject: 'chatgpt' },
    ]);
  });

  test.each([
    ['in the middle of a round', 30],
    ['as the last of a round', 3],
  ])('one answer of another model is no new model: %s', async (_words, prompts) => {
    let odd: string | undefined;
    let tries = 0;
    // The engine says what answered only when the answer stands there: the first try is told, and the second kept.
    const spy = vi
      .spyOn(perplexityAdapter, 'ask')
      .mockImplementation(async (question: Question, through: ThroughBrowser | ThroughApi) => {
        const isOdd = question.prompt === odd;
        if (isOdd) tries += 1;
        if (isOdd && tries === 1) return { failed: 'setting_mismatch' as const, detail: 'Model B answered' };
        const came: AskedAnswer = await askPerplexity(question, through as ThroughBrowser & ThroughApi);
        return 'failed' in came ? came : { ...came, model_name: isOdd ? 'Model B' : 'Model A' };
      });
    const world = await open({ engines: ['perplexity'], prompts }, () => good);
    await world.go(0);
    const second = (await world.runs())[1];
    odd = String((await app.find('prompts', String(second?.prompt_id)))?.text);
    await world.go(4);
    const runs = await world.runs();
    expect(runs.map(({ state }) => state)).toEqual(Array(prompts).fill('ok'));
    const at = runs.findIndex(({ id }) => id === second?.id);
    expect(at === prompts - 1).toBe(prompts === 3);
    expect(runs[at]).toMatchObject({
      in_headline: false,
      setting: { model: 'Model B', round_model: 'Model A' },
    });
    expect(runs.filter(({ in_headline }) => in_headline)).toHaveLength(prompts - 1);
    // The next round has the usual model, as every round before it.
    const next = await open({ engines: ['perplexity'] }, () => good);
    await next.go(0);
    spy.mockRestore();
    expect(await next.runs()).toMatchObject([{ state: 'ok', setting: { model: 'Model A' } }]);
    expect(await query(app, sql`select * from annotations`)).toEqual([]);
  });

  test('a round whose first answer is of a smaller model than its canary does not begin with it', async () => {
    let turn = 0;
    const world = await open({}, (prompt) => {
      if (prompt === '') turn += 1;
      return { ...good, model: turn <= 1 ? 'Model A' : 'Model B' };
    });
    await world.go(3);
    expect(await world.runs()).toMatchObject([
      { state: 'ok', in_headline: false, setting: { model: 'Model B', round_model: 'Model A' } },
    ]);
    expect(await query(app, sql`select * from annotations`)).toEqual([]);
  });
});

describe('a run that fails', () => {
  test.each([
    ['challenged', { wall: 'captcha' }],
    ['signed_out', { wall: 'sign_in' }],
    ['rate_limited', { tree: 'document "ChatGPT"\n  Too many requests\n  textbox e2 "Chat with ChatGPT"' }],
  ] as const)('is tried once more in the round, and then has failed: %s', async (reason, page) => {
    const world = await open({}, () => page);
    await world.go(0);
    expect(await world.runs()).toMatchObject([{ state: 'retrying', failed_reason: reason }]);
    expect((await world.round())?.state).toBe('open');
    await world.go(3);
    expect(await world.runs()).toMatchObject([{ state: 'failed', failed_reason: reason, named: null }]);
    expect(await world.round()).toMatchObject({ failed: 1, read: 0 });
    expect(world.browser.typed).toEqual([]);
  });

  test('the second try may be the good one', async () => {
    let tries = 0;
    const world = await open({}, (prompt) => {
      if (prompt === '') tries += 1;
      return prompt === '' && tries === 1 ? { wall: 'captcha' } : good;
    });
    await world.go(3);
    expect(await world.runs()).toMatchObject([{ state: 'ok', failed_reason: null }]);
  });

  test('an engine whose canary cannot be read is left out of the round', async () => {
    const world = await open({ engines: ['chatgpt', 'perplexity'], prompts: 2 }, () => good, {
      text: ['I do not know.'],
    });
    await world.go(1);
    expect((await world.runs()).map(({ state, failed_reason }) => [state, failed_reason])).toEqual(
      Array(4).fill(['failed', 'interface_changed']),
    );
    expect(await world.round()).toMatchObject({
      skipped_engines: { chatgpt: 'interface_changed', perplexity: 'interface_changed' },
      failed: 4,
    });
    expect(new Set(world.engine.asked)).toEqual(new Set(['What is 12 times 12?']));
    // The run that asked it is told apart, with the version of the adapter that has to be mended.
    const asked = (await world.runs()).filter(({ asked_at }) => asked_at !== null);
    expect(asked.map(({ engine }) => engine).sort()).toEqual(['chatgpt', 'perplexity']);
    for (const run of asked) {
      expect(run).toMatchObject({
        adapter_version: `${run.engine}-web-1`,
        setting: { at_canary: true, place: 'cloud' },
      });
    }
  });

  test('a wall before the canary is counted as one, and the canary is asked again', async () => {
    let isWalled = true;
    const world = await open({ engines: ['perplexity'] }, () => (isWalled ? { wall: 'captcha' } : good));
    await world.go(0);
    expect(await world.runs()).toMatchObject([
      {
        state: 'retrying',
        failed_reason: 'challenged',
        adapter_version: 'perplexity-web-1',
        setting: { at_canary: true },
      },
    ]);
    isWalled = false;
    await world.go(2);
    expect(world.engine.asked[0]).toBe('What is 12 times 12?');
    const [run] = await world.runs();
    expect(run?.state).toBe('ok');
    expect(run?.setting).not.toHaveProperty('at_canary');
  });

  test('another model than that of the round is asked again, and then shown outside of the headline', async () => {
    let turn = 0;
    const world = await open({ prompts: 2 }, (prompt) => {
      if (prompt === '') turn += 1;
      // The canary and the first prompt have the one model, and all that comes after has another.
      return { ...good, model: turn <= 2 ? 'Model A' : 'Model B' };
    });
    await world.go(4);
    const runs = await world.runs();
    expect(runs.map((run) => [run.state, run.in_headline, (run.setting as { model: string }).model])).toEqual(
      [
        ['ok', true, 'Model A'],
        ['ok', false, 'Model B'],
      ],
    );
  });

  test('a paused account opens no page, and its runs fail as signed out', async () => {
    const world = await open({ prompts: 2 }, () => good);
    await world.go(0);
    const asked = world.browser.opened.length;
    // It is paused while the round goes on.
    await query(
      app,
      sql`update accounts set paused_at = ${app.clock.now()} where id = ${world.account_ids[0]}`,
    );
    await world.go(3);
    expect(await world.runs()).toMatchObject([
      { state: 'ok' },
      { state: 'failed', failed_reason: 'signed_out' },
    ]);
    expect(world.browser.opened).toHaveLength(asked);
  });

  test('the third wall in a row is handed to a person, and the run goes on when it is handed back', async () => {
    let isWalled = true;
    const world = await open({ prompts: 3 }, () => (isWalled ? { wall: 'captcha' } : good));
    const handed = () =>
      query(
        app,
        sql<{ id: string; reason: string; session_id: string; state: string }>`
          select h.id, h.reason, h.session_id, h.state from handoffs h join browser_sessions s on s.id = h.session_id
          where s.product_id = ${world.product.id}`,
      );
    for (let turn = 0; turn < 90 && (await handed()).length === 0; turn += 1) {
      await worker.work();
      await world.browser.turn();
      app.clock.advance(60_000);
    }
    expect(await handed()).toMatchObject([{ reason: 'captcha', state: 'open' }]);
    const states = async () => (await world.runs()).map(({ state }) => state).sort();
    expect(await states()).toEqual(['planned', 'retrying', 'retrying']);

    const [handoff] = await handed();
    isWalled = false;
    const now = app.clock.now();
    await query(
      app,
      sql`update handoffs set state = 'returned', taken_at = ${now}, ended_at = ${now}, next_reminder_at = null
        where id = ${handoff?.id}`,
    );
    await query(app, sql`update browser_sessions set state = 'running' where id = ${handoff?.session_id}`);
    await world.go(3);
    expect(await states()).toEqual(['ok', 'ok', 'ok']);
    expect(await handed()).toHaveLength(1);
  });
});

test('while nothing may be changed a run waits, and its round is not stopped', async () => {
  const world = await open({}, () => good);
  await stillSignedIn(app);
  await app.staff.owner.ok('switch.set', { key: 'read_only', is_on: true, reason: 'A test of the switch' });
  await worker.work();
  expect(world.browser.opened).toEqual([]);
  await stillSignedIn(app);
  await app.staff.owner.ok('switch.set', { key: 'read_only', is_on: false, reason: 'The test is over' });
  await world.go(1);
  expect(await world.runs()).toMatchObject([{ state: 'ok' }]);
});

describe('what ends a round', () => {
  const stopped = async (world: Awaited<ReturnType<typeof open>>, reason: string) => {
    expect(await world.round()).toMatchObject({ state: 'stopped', state_reason: reason, read: 1 });
    const runs = await world.runs();
    expect(runs.map(({ state }) => state)).toEqual(['ok', ...Array(runs.length - 1).fill('planned')]);
    const asked = world.engine.asked.length;
    await world.go(2);
    expect(world.engine.asked).toHaveLength(asked);
    expect(
      (await app.events())
        .filter(({ product_id }) => product_id === world.product.id)
        .map(({ name }) => name),
    ).toContain('round.stopped');
  };

  test('the budget is spent', async () => {
    const world = await open({ engines: ['perplexity'], prompts: 3 }, () => good);
    await world.go(0);
    await buildBudget(app.build, { org_id, product_id: world.product.id, amount_micros: 100 });
    await world.go(1);
    await stopped(world, 'budget');
  });

  test('the product is paused', async () => {
    const world = await open({ engines: ['perplexity'], prompts: 3 }, () => good);
    await world.go(0);
    await query(
      app,
      sql`update products set paused = true, paused_at = ${app.clock.now()} where id = ${world.product.id}`,
    );
    await world.go(1);
    await stopped(world, 'product_paused');
  });

  test('kill.browser comes on', async () => {
    const world = await open({ engines: ['perplexity'], prompts: 3 }, () => good);
    await world.go(0);
    await stillSignedIn(app);
    await app.staff.owner.ok('kill.browser', { on: true, reason: 'A test of the switch' });
    await world.go(1);
    await stillSignedIn(app);
    await app.staff.owner.ok('kill.browser', { on: false, reason: 'The test is over' });
    await stopped(world, 'browser_off');
  });
});

describe('an engine by its API', () => {
  const came = {
    model: 'model-a',
    output: [{ type: 'message', content: [{ type: 'output_text', text: '144', annotations: [] }] }],
  };
  const okJson = (body: unknown) =>
    new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });
  const errJson = (status: number, body: unknown, headers: Record<string, string> = {}) =>
    new Response(JSON.stringify(body), {
      status,
      headers: { 'content-type': 'application/json', ...headers },
    });
  const through = async (
    respond: (asked: string) => Response | Promise<Response>,
    hours = 3,
    prompts = 1,
  ) => {
    await connectProvider(app, {
      org_id,
      provider: 'chatgpt',
      credential: { api_key: 'sk-test-chatgpt-key' },
    });
    const asked: { input: string; tools?: unknown }[] = [];
    apiHandler = async (body) => {
      asked.push(body);
      return respond(body.input);
    };
    try {
      const world = await open({ api_engines: ['chatgpt'], accounts: false, prompts }, () => good);
      await world.go(hours);
      return { world, asked };
    } finally {
      apiHandler = null;
      await query(app, sql`delete from connections where provider = 'chatgpt'`);
    }
  };

  test('is a series of its own, through the real chatgpt connector adapter', async () => {
    const { world, asked } = await through(() => okJson(came));
    expect(await world.runs()).toMatchObject([
      { state: 'ok', interface: 'api', searched: 'no', browser_session_id: null, screenshot_key: null },
    ]);
    expect(asked).toMatchObject([
      {
        input: 'What is 12 times 12?',
        tools: [{ type: 'web_search', user_location: { type: 'approximate', country: 'US' } }],
      },
      { input: expect.any(String) },
    ]);
  });

  test('that breaks each time has failed after the last try of the job, and the round is closed', async () => {
    const { world } = await through(
      // Invalid shape fails the real adapter immediately (avoiding `clock.wait` inside `http.ts` retry backoff).
      () => okJson({ model: 'model-a', output: [] }),
      40,
    );
    expect(await world.runs()).toMatchObject([{ state: 'failed', failed_reason: 'interface_changed' }]);
    expect(await world.round()).toMatchObject({ state: 'closed', read: 0, failed: 1 });
  });

  test.each([
    [
      401,
      { error: { message: 'bad key', code: 'invalid_api_key', type: 'invalid_request_error' } },
      'not_connected',
      'signed_out',
    ],
    [403, { error: { message: 'denied', type: 'permission_error' } }, 'forbidden', 'signed_out'],
  ] as const)(
    'HTTP %i from the real adapter leaves the engine out as %s',
    async (status, body, reason, failed_reason) => {
      const { world, asked } = await through(
        (prompt) => (prompt.startsWith('What is 12') ? okJson(came) : errJson(status, body)),
        1,
        2,
      );
      expect(asked).toHaveLength(2);
      expect(await world.runs()).toMatchObject([
        { state: 'failed', failed_reason },
        { state: 'failed', failed_reason },
      ]);
      expect(await world.round()).toMatchObject({ skipped_engines: { chatgpt: reason } });
    },
  );

  test.each([
    [400, { error: { message: 'bad request', type: 'invalid_request_error' } }],
    [404, { error: { message: 'not found', type: 'invalid_request_error' } }],
  ] as const)('HTTP %i refusing one prompt lets the others finish', async (status, body) => {
    let odd: string | null = null;
    const { world, asked } = await through(
      (prompt) => {
        if (prompt.startsWith('What is 12')) return okJson(came);
        odd ??= prompt;
        if (prompt === odd) return errJson(status, body);
        return okJson(came);
      },
      3,
      4,
    );
    const runs = await world.runs();
    expect(runs.map(({ state }) => state).sort()).toEqual(['failed', 'ok', 'ok', 'ok']);
    expect(runs.find(({ state }) => state === 'failed')).toMatchObject({
      failed_reason: 'interface_changed',
    });
    expect(await world.round()).toMatchObject({ skipped_engines: {}, read: 3, failed: 1 });
    // The canary, four prompts, and the second try of the one.
    expect(asked).toHaveLength(6);
  });

  test('marks a new model annotation when a later API round answers with another model', async () => {
    await connectProvider(app, {
      org_id,
      provider: 'chatgpt',
      credential: { api_key: 'sk-test-chatgpt-key' },
    });
    let model = 'model-a';
    apiHandler = async () =>
      okJson({
        model,
        output: [{ type: 'message', content: [{ type: 'output_text', text: '144', annotations: [] }] }],
      });
    try {
      const world = await open({ api_engines: ['chatgpt'], accounts: false, prompts: 1 }, () => good);
      await world.go(1);
      // A consumer run on another model must not affect the API series comparison.
      const [consumerRound] = await query<{ id: string }>(
        app,
        sql`insert into sample_rounds (org_id, product_id, prompt_set_id, set_version, trigger, state, opens_at, opened_at, closed_at)
            values (${org_id}, ${world.product.id}, ${world.set.id}, ${world.set.version}, 'person', 'closed', ${app.clock.now()}, ${app.clock.now()}, ${app.clock.now()})
            returning id`,
      );
      await query(
        app,
        sql`insert into samples (org_id, product_id, prompt_id, round_id, run_no, kind, engine, interface, state, asked_at, sampled_at, setting)
            select org_id, product_id, prompt_id, ${consumerRound?.id}, 1, kind, engine, 'consumer', 'ok',
              asked_at + interval '1 minute', sampled_at + interval '1 minute', '{"model":"consumer-only"}'::jsonb
            from samples where product_id = ${world.product.id} limit 1`,
      );
      app.clock.advance(7 * 24 * hourMs);
      model = 'model-b';
      await worker.add('sample.round_plan', {
        org_id,
        product_id: world.product.id,
        prompt_set_id: world.set.id,
      });
      await world.go(1);
      const annotations = await query(
        app,
        sql<{ kind: string; subject: string; note: string }>`
          select kind, subject, note from annotations where org_id = ${org_id}`,
      );
      expect(annotations).toMatchObject([
        {
          kind: 'engine_release',
          subject: 'chatgpt',
          note: 'model-b answers now, where model-a did before',
        },
      ]);
    } finally {
      apiHandler = null;
      await query(app, sql`delete from connections where provider = 'chatgpt'`);
    }
  });
});
