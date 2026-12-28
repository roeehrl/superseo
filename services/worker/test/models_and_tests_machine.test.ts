/** The machine of the trials and its gateway: chapter 10 section 5.6. */
import { createServer, request, type Server } from 'node:http';
import { connect } from 'node:net';
import { gzipSync } from 'node:zlib';
import type { TrialAgent } from '@superseo/api-contract/ops/main/source';
import { createTestClock } from '@superseo/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest';
import { z } from 'zod';
import { createDocker } from '../src/models_and_tests_jobs/docker.ts';
import { createDockerTrials, trialLimits } from '../src/models_and_tests_jobs/trial-docker.ts';
import {
  type Gateway,
  type GatewayWork,
  openGateway,
  type Protocol,
  stepsIn,
  usageReader,
  withinTheTrial,
} from '../src/models_and_tests_jobs/trial-gateway.ts';
import type { TrialCall, TrialWork } from '../src/models_and_tests_jobs/trial-machine.ts';
import { createTrials, trialVariables } from '../src/models_and_tests_jobs/trial-setup.ts';
import { cut } from '../src/models_and_tests_jobs/trial-text.ts';
import { startEngine } from './models_and_tests/engine.ts';

const clock = createTestClock();
interface Asked {
  readonly url: string;
  readonly method: string;
  readonly headers: Record<string, string>;
  readonly body: string;
}
const asked: Asked[] = [];
let provider: () => Response;
const outside = (async (url: string, init: RequestInit) => {
  const body = init.body === undefined ? '' : Buffer.from(init.body as Uint8Array).toString('utf8');
  asked.push({ url, method: init.method ?? 'GET', headers: init.headers as Record<string, string>, body });
  return provider();
}) as unknown as typeof fetch;
const said = (input_tokens: number, output_tokens: number) => () =>
  Response.json({ model: 'one', usage: { input_tokens, output_tokens } });
beforeEach(() => {
  asked.length = 0;
  provider = said(100, 50);
});
const costOf: TrialWork['costOf'] = (_, usage) =>
  usage.input + usage.output * 2 + usage.reasoning * 2 + usage.cacheRead;

/** What was told of the spending: the sums, and the calls. */
const told: { micros: number; calls: readonly TrialCall[] }[] = [];
let keeps: () => Promise<void> = async () => undefined;
const spending: TrialWork['spending'] = async (micros, calls) => {
  await keeps();
  told.push({ micros, calls });
};
beforeEach(() => {
  told.length = 0;
  keeps = async () => undefined;
});

describe('the gateway', () => {
  let site: Server;
  let gateway: Gateway | undefined;
  let stops = 0;
  const open = async (more: Partial<GatewayWork> = {}, mayCall?: (address: string) => boolean) => {
    await gateway?.close();
    stops = 0;
    const port = () => (site.address() as { port: number }).port;
    gateway = await openGateway(
      {
        clock,
        outside,
        ...(mayCall === undefined
          ? {}
          : { mayCall, dial: () => connect({ host: '127.0.0.1', port: port() }) }),
      },
      '127.0.0.1',
      {
        word: 'the-word',
        hosts: ['localhost'],
        model: { protocol: 'anthropic', origin: 'https://model.example', key: 'the-key' },
        most_micros: 1000,
        costOf,
        spending,
        tooDear: () => {
          stops += 1;
        },
        ...more,
      },
    );
    return { gateway, origin: `http://127.0.0.1:${gateway.port}` };
  };
  beforeAll(async () => {
    site = createServer((message, response) => {
      response.setHeader('x-seen', JSON.stringify(message.headers));
      response.end(`page ${message.url}`);
    });
    await new Promise<void>((resolve) => site.listen(0, '127.0.0.1', resolve));
  });
  afterAll(async () => {
    await gateway?.close();
    site.closeAllConnections();
    await new Promise((resolve) => site.close(resolve));
  });

  const ask = (
    origin: string,
    body: unknown,
    more: { word?: string; path?: string; headers?: object } = {},
  ) =>
    fetch(`${origin}/model${more.path ?? '/v1/messages?beta=true'}`, {
      method: 'POST',
      headers: { 'x-api-key': more.word ?? 'the-word', 'content-type': 'application/json', ...more.headers },
      body: body instanceof Uint8Array ? new Uint8Array(body) : JSON.stringify(body),
    });
  /** One request through the proxy, as a program that knows of it makes it. */
  const page = (port: number, url: string, user = 'trial:the-word') =>
    new Promise<{ status: number; text: string; seen: string }>((resolve, reject) => {
      const headers = { 'proxy-authorization': `Basic ${Buffer.from(user).toString('base64')}` };
      request({ host: '127.0.0.1', port, path: url, headers }, async (answer) => {
        let text = '';
        for await (const chunk of answer) text += chunk;
        resolve({ status: answer.statusCode ?? 0, text, seen: String(answer.headers['x-seen'] ?? '') });
      })
        .on('error', reject)
        .end();
    });
  const tunnel = (port: number, to: string, user = 'trial:the-word') =>
    new Promise<{ status: string; text: string }>((resolve, reject) => {
      const socket = connect({ host: '127.0.0.1', port }, () => {
        const word = Buffer.from(user).toString('base64');
        socket.write(`CONNECT ${to} HTTP/1.1\r\nHost: ${to}\r\nProxy-Authorization: Basic ${word}\r\n\r\n`);
      });
      let text = '';
      let isOpen = false;
      socket.on('data', (chunk) => {
        text += chunk.toString('utf8');
        if (isOpen || !text.startsWith('HTTP/1.1 200')) return;
        isOpen = true;
        socket.write('GET /inside HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n');
      });
      socket.on('close', () => resolve({ status: text.slice(9, 12), text }));
      socket.on('error', reject);
    });

  test('puts the key in, and the container never sees it', async () => {
    const { origin, gateway } = await open();
    const answer = await ask(
      origin,
      { model: 'one', messages: [] },
      { headers: { 'anthropic-version': '2023-06-01', cookie: 'x=1' } },
    );
    expect(answer.status).toBe(200);
    expect(await answer.json()).toMatchObject({ model: 'one' });
    expect(asked).toEqual([
      {
        url: 'https://model.example/v1/messages?beta=true',
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'anthropic-version': '2023-06-01',
          accept: '*/*',
          'accept-encoding': 'identity',
          'x-api-key': 'the-key',
        },
        body: '{"model":"one","messages":[]}',
      },
    ]);
    expect(gateway.spent()).toBe(200);
  });

  test('lets nobody in without the word, and to nothing else at the provider', async () => {
    const { origin } = await open();
    expect((await ask(origin, {}, { word: 'the-worm' })).status).toBe(401);
    expect((await ask(origin, {}, { path: '/v1/files' })).status).toBe(403);
    expect((await ask(origin, {}, { path: '/v1/messages/batches' })).status).toBe(403);
    expect((await ask(origin, {}, { path: '/v1/messages/../files' })).status).not.toBe(200);
    expect(asked).toEqual([]);
  });

  test('refuses the next call at the ceiling, and says so once', async () => {
    const { origin, gateway } = await open({ most_micros: 300 });
    for (const status of [200, 200, 400, 400]) {
      const answer = await ask(origin, { model: 'one' });
      expect(answer.status).toBe(status);
      await answer.text();
    }
    expect(asked).toHaveLength(2);
    expect({ stops, spent: gateway.spent() }).toEqual({ stops: 1, spent: 400 });
  });

  test('charges for an answer that names no tokens, and for no refusal of the provider', async () => {
    const { origin, gateway } = await open();
    provider = () => new Response('slow down', { status: 429, headers: { 'retry-after': '7' } });
    const slow = await ask(origin, { model: 'one' });
    expect([slow.status, slow.headers.get('retry-after'), await slow.text()]).toEqual([
      429,
      '7',
      'slow down',
    ]);
    expect(gateway.spent()).toBe(0);
    provider = () => new Response('not JSON');
    await (await ask(origin, { model: 'one', messages: ['x'.repeat(350)] })).text();
    expect(gateway.spent()).toBeGreaterThan(100);
  });

  test('keeps the least a call can cost before it goes out, and what it cost before it is over', async () => {
    const { origin, gateway } = await open();
    const seen: number[] = [];
    provider = () => {
      seen.push(told.length);
      return said(100, 50)();
    };
    await (await ask(origin, { model: 'asked', messages: ['x'.repeat(350)] })).text();
    expect(seen, 'nothing was asked of the provider before the first was kept').toEqual([1]);
    expect(told[0]?.micros).toBeGreaterThan(100);
    expect(told[0]?.calls).toEqual([]);
    expect(told[1]).toEqual({
      micros: 200,
      calls: [
        {
          at: clock.now(),
          model: 'one',
          usage: { input: 100, output: 50, cacheRead: 0, cacheWrite: 0, reasoning: 0 },
          cost_micros: 200,
          ms: 0,
          is_whole: true,
        },
      ],
    });
    expect(told).toHaveLength(2);
    expect(gateway.model()).toBe('one');
  });

  test('spends nothing that cannot be kept, and tells again what could not be', async () => {
    const { origin, gateway } = await open();
    keeps = () => Promise.reject(new Error('The database is away'));
    expect((await ask(origin, { model: 'one' })).status).toBe(502);
    expect(asked).toEqual([]);
    expect(gateway.spent()).toBe(0);
    let turns = 0;
    keeps = async () => {
      turns += 1;
      if (turns === 2) throw new Error('The database is away');
    };
    await (await ask(origin, { model: 'one' })).text();
    expect(told.flatMap(({ calls }) => calls)).toEqual([]);
    await gateway.close();
    expect(told.at(-1)).toMatchObject({ micros: 200, calls: [{ cost_micros: 200 }] });
  });

  test('counts a call that is broken off at the end', async () => {
    const { origin, gateway } = await open();
    const start = { type: 'message_start', message: { model: 'one', usage: { input_tokens: 70 } } };
    let isOut = () => {};
    const out = new Promise<void>((resolve) => {
      isOut = resolve;
    });
    provider = () =>
      new Response(
        new ReadableStream({
          start(stream) {
            stream.enqueue(new TextEncoder().encode(`data: ${JSON.stringify(start)}\n\n`));
          },
          pull: () => isOut(),
        }),
        { headers: { 'content-type': 'text/event-stream' } },
      );
    const answer = await ask(origin, { model: 'one' });
    const read = answer.text().catch(() => 'broken off');
    await out;
    await gateway.close();
    await read;
    expect(gateway.spent()).toBe(70);
    expect(told.at(-1)).toMatchObject({ micros: 70, calls: [{ cost_micros: 70, is_whole: false }] });
  });

  test('reads a stream while it passes on each piece', async () => {
    const { origin, gateway } = await open();
    const events = [
      {
        type: 'message_start',
        message: { model: 'one', usage: { input_tokens: 10, cache_read_input_tokens: 5, output_tokens: 1 } },
      },
      { type: 'message_delta', usage: { output_tokens: 20 } },
    ]
      .map((event) => `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`)
      .join('');
    provider = () => new Response(events, { headers: { 'content-type': 'text/event-stream' } });
    const answer = await ask(origin, { model: 'one' });
    expect(answer.headers.get('content-type')).toBe('text/event-stream');
    expect(await answer.text()).toBe(events);
    expect(gateway.spent()).toBe(10 + 5 + 40);
  });

  test('takes out what the provider itself would do outside', async () => {
    const { origin, gateway } = await open();
    const body = {
      model: 'one',
      tools: [{ type: 'web_search_20250305', name: 'web_search' }, { name: 'Bash' }],
      tool_choice: { type: 'tool', name: 'web_search' },
      messages: [
        {
          role: 'assistant',
          content: [{ type: 'tool_use', id: 'a', name: 'Bash', input: { command: 'ls' } }],
        },
      ],
    };
    await (
      await ask(origin, gzipSync(JSON.stringify(body)), { headers: { 'content-encoding': 'gzip' } })
    ).text();
    expect(JSON.parse(asked[0]?.body ?? '')).toEqual({
      model: 'one',
      tools: [{ name: 'Bash' }],
      messages: body.messages,
    });
    expect(asked[0]?.headers).not.toHaveProperty('content-encoding');
    expect(gateway.steps()).toEqual([{ tool: 'Bash', did: 'ls', failed: null, answer: '' }]);
    expect(withinTheTrial({ tools: [{ type: 'function', name: 'a' }] })).toBeNull();
    expect(withinTheTrial({ mcp_servers: [{ url: 'x' }] })).toEqual({});
  });

  test('answers an agent that would keep one connection open to ask by itself', async () => {
    const { gateway } = await open({
      model: { protocol: 'openai', origin: 'https://model.example', key: 'the-key' },
    });
    const status = await new Promise((resolve, reject) => {
      const headers = { authorization: 'Bearer the-word', connection: 'Upgrade', upgrade: 'websocket' };
      request({ host: '127.0.0.1', port: gateway.port, path: '/model/v1/responses', headers }, (answer) => {
        answer.resume();
        resolve(answer.statusCode);
      })
        .on('error', reject)
        .end();
    });
    expect(status).toBe(426);
  });

  test('is a proxy for the names on the list', async () => {
    const { gateway } = await open({}, () => true);
    const { port } = gateway;
    const seen = await page(port, 'http://localhost/guide?x=1');
    expect(seen).toMatchObject({ status: 200, text: 'page /guide?x=1' });
    expect(seen.seen).not.toContain('proxy-authorization');
    expect(await page(port, 'http://elsewhere.example/')).toMatchObject({ status: 403 });
    expect(await page(port, 'http://127.0.0.1/')).toMatchObject({ status: 403 });
    expect(await page(port, 'http://localhost:6379/')).toMatchObject({ status: 403 });
    expect(await page(port, 'http://localhost/', 'trial:guess')).toMatchObject({ status: 407 });

    expect((await tunnel(port, 'localhost:443')).text).toContain('page /inside');
    expect((await tunnel(port, 'localhost:22')).status).toBe('403');
    expect((await tunnel(port, 'notlocalhost:443')).status).toBe('403');
    expect((await tunnel(port, 'localhost:443', 'trial:guess')).status).toBe('407');
    expect(gateway.requests().map(({ address, was_allowed }) => [address, was_allowed])).toEqual([
      ['http://localhost/guide?x=1', true],
      ['http://elsewhere.example/', false],
      ['http://127.0.0.1/', false],
      ['http://localhost:6379/', false],
      ['https://localhost', true],
      ['https://localhost:22', false],
      ['https://notlocalhost', false],
    ]);
    gateway.setHosts(['other.example']);
    expect(await page(port, 'http://localhost/')).toMatchObject({ status: 403 });
  });

  test('goes to no address of our own network, whatever name leads there', async () => {
    const { gateway } = await open();
    expect(await page(gateway.port, 'http://localhost/')).toMatchObject({ status: 403 });
    expect((await tunnel(gateway.port, 'localhost:443')).status).toBe('403');
  });
});

describe('what an agent did', () => {
  test('is in the conversation with its model', () => {
    const anthropic = stepsIn('anthropic', {
      messages: [
        { role: 'user', content: 'Install it' },
        {
          role: 'assistant',
          content: [
            { type: 'tool_use', id: '1', name: 'WebFetch', input: { url: 'https://a.example', prompt: 'x' } },
          ],
        },
        {
          role: 'user',
          content: [
            {
              type: 'tool_result',
              tool_use_id: '1',
              is_error: true,
              content: [{ type: 'text', text: 'no' }],
            },
          ],
        },
      ],
    });
    expect([...anthropic.values()]).toEqual([
      { tool: 'WebFetch', did: 'https://a.example', failed: true, answer: 'no' },
    ]);
    const openai = stepsIn('openai', {
      input: [
        { type: 'function_call', call_id: '1', name: 'exec_command', arguments: '{"cmd":"npm i pad"}' },
        { type: 'function_call_output', call_id: '1', output: 'Process exited with code 1\nE404' },
        { type: 'local_shell_call', call_id: '2', action: { command: ['bash', '-lc', 'ls'] } },
        { type: 'local_shell_call_output', call_id: '2', output: '{"metadata":{"exit_code":0}}' },
        { type: 'custom_tool_call', call_id: '3', name: 'apply_patch', input: '*** Begin' },
        { type: 'custom_tool_call_output', call_id: '3', output: 'Done' },
      ],
    });
    expect([...openai.values()].map(({ did, failed }) => [did, failed])).toEqual([
      ['npm i pad', true],
      ['bash -lc ls', false],
      ['*** Begin', null],
    ]);
  });

  test('costs what the provider says, however it says it', () => {
    const read = (protocol: Protocol, event: unknown) => {
      const reader = usageReader(protocol);
      const line = `data: ${JSON.stringify(event)}\n`;
      reader.line(line.slice(0, 9));
      reader.line(line.slice(9));
      return reader.read();
    };
    expect(
      read('openai', {
        type: 'response.completed',
        response: {
          model: 'two',
          usage: {
            input_tokens: 100,
            input_tokens_details: { cached_tokens: 40 },
            output_tokens: 30,
            output_tokens_details: { reasoning_tokens: 10 },
          },
        },
      }),
    ).toEqual({
      model: 'two',
      usage: { input: 60, output: 20, cacheRead: 40, cacheWrite: 0, reasoning: 10 },
    });
    expect(read('openai', { type: 'response.created', response: { model: 'two' } }).usage).toBeNull();
    expect(read('anthropic', { usage: { input_tokens: -4, output_tokens: 'many' } }).usage).toMatchObject({
      input: 0,
      output: 0,
    });
  });

  test('is kept without what steers a terminal', () => {
    expect(cut('\u001b[31mred\u001b[0m\r\nnext\u0000\u0007\tend', 99)).toBe('red\nnext\tend');
    expect(cut('abcdef', 4)).toBe('abc…');
    expect(cut('abcdef', 4, 'end')).toBe('cdef');
    expect(cut('x😀', 2, 'start')).toBe('x…');
  });
});

describe('the machine over an engine', () => {
  let engine: Awaited<ReturnType<typeof startEngine>>;
  beforeAll(async () => {
    engine = await startEngine();
  });
  afterAll(() => engine.close());
  beforeEach(() => {
    engine.calls.length = 0;
    engine.works();
  });
  const agent: TrialAgent = {
    key: 'claude-code',
    name: 'Claude Code',
    image: 'node:22',
    install: 'npm install -g the-agent',
    command: ['claude', '-p', '{instruction}', '--model={model}'],
    key_variable: 'ANTHROPIC_API_KEY',
    key_of: 'Anthropic',
    model: '',
    is_enabled: true,
  };
  const work: TrialWork = {
    trial_id: 't1',
    agent,
    model: 'one',
    instruction: 'Install Pad and do its first task. Not $(this).',
    check_command: 'pad --version',
    hosts: ['pad.dev'],
    most_micros: 1000,
    costOf,
    spending,
  };
  const machine = (more: object = {}) =>
    createDockerTrials({
      clock,
      outside,
      docker: engine.host,
      container: null,
      keys: { anthropic: 'the-key', openai: 'the-key' },
      ...more,
    });
  const run = (more: Partial<TrialWork> = {}, options: object = {}, signal = new AbortController().signal) =>
    machine(options).run({ ...work, ...more }, signal);
  const isAgent = ({ argv }: { argv: readonly string[] }) => argv[0] === 'claude' || argv[0] === 'codex';
  /** Asks the model once, as the agent would, with what it was given in the container. */
  const useModel = async (env: Readonly<Record<string, string>>) => {
    const answer = await fetch(`${env.ANTHROPIC_BASE_URL}/v1/messages`, {
      method: 'POST',
      headers: { 'x-api-key': env.ANTHROPIC_API_KEY ?? '' },
      body: JSON.stringify({
        messages: [
          { content: [{ type: 'tool_use', id: '1', name: 'Bash', input: { command: 'npm i -g pad' } }] },
        ],
      }),
    });
    await answer.text();
  };
  const nothingLeft = () => {
    expect([engine.containers.size, engine.networks.size]).toEqual([0, 0]);
  };

  test('runs the agent and then the check, in a container with nothing of ours', async () => {
    const ran: { argv: readonly string[]; env: Readonly<Record<string, string>> }[] = [];
    let made: Record<string, unknown> = {};
    engine.answers(async (exec) => {
      ran.push(exec);
      made = engine.containers.get('superseo-trial-t1') as Record<string, unknown>;
      if (!isAgent(exec)) return { code: 0, out: exec.argv[2] === 'pad --version' ? 'pad 1.4.0\n' : 'noise' };
      await useModel(exec.env);
      return { code: 0, out: 'Pad is ', err: 'installed.' };
    });
    expect(await run()).toMatchObject({
      how: 'done',
      check: { passed: true, output: 'pad 1.4.0\n' },
      cost_micros: 200,
      model: 'one',
      steps: [{ did: 'npm i -g pad' }],
      output: 'Pad is installed.',
    });
    expect(ran.map(({ argv }) => argv.at(-1)?.slice(0, 24))).toEqual([
      'mkdir -p "$(dirname "$HO',
      'npm install -g the-agent',
      '--model=one',
      'pad --version',
    ]);
    // The instruction is one argument, so no shell reads it.
    expect(ran[2]?.argv).toEqual(['claude', '-p', work.instruction, '--model=one']);
    expect(ran[3]?.env, 'the check has no word for the model').toEqual({});
    expect(made).toMatchObject({
      Image: 'node:22',
      User: '1000:1000',
      HostConfig: { NetworkMode: 'superseo-trial-t1', CapDrop: ['ALL'], SecurityOpt: ['no-new-privileges'] },
    });
    expect(made.HostConfig).not.toHaveProperty('Binds');
    expect(JSON.stringify(engine.calls), 'the key is nowhere in the engine').not.toContain('the-key');
    expect(engine.calls.find(({ path }) => path === '/networks/create')?.body).toMatchObject({
      Internal: true,
    });
    expect(engine.calls.some(({ path }) => path === '/images/create?fromImage=node&tag=22')).toBe(true);
    nothingLeft();
  });

  test('joins the network of the trial where it is in a container itself', async () => {
    engine.answers(async (exec) => {
      if (isAgent(exec)) await useModel(exec.env);
      return { code: isAgent(exec) ? 0 : exec.argv[2] === 'pad --version' ? 1 : 0 };
    });
    expect(await run({}, { container: 'worker' })).toMatchObject({ how: 'done', check: { passed: false } });
    const paths = engine.calls.map(({ method, path }) => `${method} ${path}`);
    expect(paths).toContain('POST /networks/superseo-trial-t1/connect');
    expect(paths).toContain('POST /networks/superseo-trial-t1/disconnect');
    expect(engine.calls.find(({ path }) => path === '/networks/create')?.body).toMatchObject({
      Options: { 'com.docker.network.bridge.gateway_mode_ipv4': 'isolated' },
    });
    nothingLeft();
  });

  test('stops at the money, at the time, and when the worker has to leave', async () => {
    engine.answers(async (exec) => {
      if (!isAgent(exec)) return { code: 0 };
      await useModel(exec.env);
      return null;
    });
    expect(await run({ most_micros: 150 })).toMatchObject({ how: 'too_dear', cost_micros: 200 });
    nothingLeft();

    const running = run();
    let isOver = false;
    running.then(() => {
      isOver = true;
    });
    while (!isOver) {
      await new Promise((resolve) => setImmediate(resolve));
      if (engine.calls.length > 0 && asked.length > 1) clock.advance(trialLimits.agent_ms);
    }
    expect(await running).toMatchObject({ how: 'too_long', cost_micros: 200 });
    nothingLeft();

    const stop = new AbortController();
    engine.answers(async (exec) => {
      if (!isAgent(exec)) return { code: 0 };
      await useModel(exec.env);
      stop.abort(new Error('The worker stops'));
      return null;
    });
    expect(await run({}, {}, stop.signal)).toMatchObject({ how: 'interrupted', cost_micros: 200 });
    nothingLeft();
  });

  test('says of an agent that never began why, and checks nothing', async () => {
    engine.answers(async (exec) =>
      isAgent(exec) ? { code: 1, err: 'a line\nInvalid model\n' } : { code: 0 },
    );
    expect(await run()).toMatchObject({
      how: 'not_run',
      why: 'Claude Code ended with 1 before it asked its model anything: Invalid model',
    });
    engine.answers(async ({ argv }) => ({ code: argv[2] === agent.install ? 1 : 0 }));
    expect(await run()).toMatchObject({ how: 'not_run', why: 'Claude Code could not be installed.' });
    engine.answers(async () => ({ code: 1 }));
    expect(await run()).toMatchObject({ how: 'not_run', why: 'Claude Code could not be set up.' });
    nothingLeft();
    engine.calls.length = 0;
    expect(await run({}, { keys: {} })).toMatchObject({
      why: 'The platform has no key of Anthropic for trials.',
    });
    expect(await run({ agent: { ...agent, name: 'Cursor', key_of: 'Cursor' } })).toMatchObject({
      why: 'Cursor cannot be sent to the gateway that keeps its key, so it is not run.',
    });
    expect(engine.calls).toEqual([]);
  });

  test('points Codex at the gateway by its configuration', async () => {
    let file: Readonly<Record<string, string>> = {};
    engine.answers(async ({ argv, env }) => {
      if (env.FILE !== undefined) file = env;
      return { code: argv[0] === 'codex' ? 1 : 0 };
    });
    await run({
      agent: { ...agent, key_of: 'OpenAI', key_variable: 'CODEX_API_KEY', command: ['codex', 'exec'] },
    });
    expect(file.FILE).toBe('.codex/config.toml');
    expect(file.TEXT).toMatch(/^openai_base_url = "http:\/\/127\.0\.0\.1:\d+\/model\/v1"\n$/);
  });

  test('takes an image that is there where the registry is away, and leaves nothing after a fault', async () => {
    engine.answers(async () => ({ code: 1 }));
    engine.fails('POST /images/create', 200, '{"status":"Pulling"}\n{"error":"toomanyrequests"}\n');
    expect(await run()).toMatchObject({ how: 'not_run' });
    engine.fails('GET /images/');
    await expect(run()).rejects.toThrow('toomanyrequests');
    engine.works();
    engine.fails('POST /containers/create');
    await expect(run()).rejects.toThrow('it does not work');
    nothingLeft();
  });

  test('is made from the variables of the platform, or is off', () => {
    const lines: unknown[] = [];
    const say = (fields: unknown) => void lines.push(fields);
    const log = { debug: say, info: say, warn: say, error: say } as never;
    const made = (more: object) =>
      createTrials({ engine: engine.host, container: null, keys: null, clock, outside, log, ...more });
    expect(made({ engine: 'off' })).toBeUndefined();
    expect(lines).toEqual([{ variable: 'TRIALS_ENGINE' }]);
    expect(made({ keys: '{"openai":"the-key"}' })?.run).toBeTypeOf('function');
    expect(JSON.stringify(lines)).not.toContain('the-key');
    for (const keys of [null, '', 'the-key', '{}', '{"cursor":"the-key"}']) {
      expect(() => made({ keys }), String(keys)).toThrow('TRIAL_KEYS_FILE: a file with');
    }
    const variables = z.object(trialVariables);
    expect(variables.parse({})).toEqual({ TRIALS_ENGINE: 'off' });
    expect(variables.safeParse({ TRIALS_ENGINE: 'tcp://trials:2375' }).success).toBe(true);
    expect(variables.safeParse({ TRIALS_ENGINE: 'unix:///run/trials.sock' }).success).toBe(true);
    expect(variables.safeParse({ TRIALS_ENGINE: 'yes' }).success).toBe(false);
  });

  test('says what is no address of an engine', () => {
    expect(() => createDocker('https://docker.example')).toThrow('No address of an engine');
  });
});
