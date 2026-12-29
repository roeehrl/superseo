import { createTestClock, createTestIds } from '@superseo/testing';
import { describe, expect, test } from 'vitest';
import { createContext, createMintCache } from '../src/core/context.ts';
import { ConnectorError } from '../src/core/errors.ts';
import { type Recording, replay } from '../src/core/recording.ts';
import { describeConnector, drive } from '../src/core/suite.ts';
import connector from '../src/providers/chatgpt/index.ts';

const api = 'https://api.openai.com/v1';
const apiKey = 'sk-proj-made-up-openai-key-000111222';
const credential = { api_key: apiKey };

const jsonHeaders = { 'content-type': 'application/json' };

const modelsResponse = {
  object: 'list',
  data: [{ id: 'gpt-4.1', object: 'model', created: 1_744_000_000, owned_by: 'openai' }],
};

const askResponse = {
  id: 'resp_001',
  object: 'response',
  model: 'gpt-4.1-2026-01-01',
  output: [
    { type: 'reasoning', id: 'rs_1', summary: [] },
    {
      type: 'web_search_call',
      id: 'ws_1',
      status: 'completed',
      action: { type: 'search', query: 'best plan set checker', queries: ['best plan set checker'] },
    },
    {
      type: 'message',
      id: 'msg_1',
      role: 'assistant',
      status: 'completed',
      content: [
        {
          type: 'output_text',
          text: 'Two tools are commonly cited: Sheetwise and Plancheck.',
          annotations: [
            {
              type: 'url_citation',
              start_index: 30,
              end_index: 39,
              url: 'https://site.example/guide?utm_source=chatgpt.com',
              title: 'How to check a plan set',
            },
            {
              type: 'url_citation',
              start_index: 44,
              end_index: 53,
              url: 'https://other.example/list',
              title: 'Best checkers',
            },
          ],
        },
      ],
    },
  ],
  usage: { input_tokens: 120, output_tokens: 45, total_tokens: 165 },
};

const modelsRecording = (name: string): Recording => ({
  provider: 'chatgpt',
  name,
  origin: 'written',
  recorded_at: null,
  source: 'https://platform.openai.com/docs/api-reference/models/list',
  exchanges: [
    {
      request: { method: 'GET', url: `${api}/models` },
      response: { status: 200, headers: jsonHeaders, json: modelsResponse },
    },
  ],
});

const askRecording = (name: string, body: unknown = askResponse): Recording => ({
  provider: 'chatgpt',
  name,
  origin: 'written',
  recorded_at: null,
  source: 'https://platform.openai.com/docs/api-reference/responses',
  exchanges: [
    {
      request: {
        method: 'POST',
        url: `${api}/responses`,
        body: {
          model: 'gpt-4.1',
          input: 'best software to check architectural drawings before submission',
          instructions: 'Respond in en.',
          tools: [{ type: 'web_search', user_location: { type: 'approximate', country: 'US' } }],
        },
      },
      response: { status: 200, headers: jsonHeaders, json: body },
    },
  ],
});

describeConnector(connector, {
  credential,
  check: {
    recording: modelsRecording('check models'),
    works: ['answers.read'],
  },
  connect: {
    given: { api_key: apiKey },
    recording: modelsRecording('connect models'),
    grant: {
      credential: { api_key: apiKey },
      external_name: 'OpenAI API',
      can_write: false,
      resources: [],
    },
  },
  reads: {
    ask: {
      args: {
        prompt: 'best software to check architectural drawings before submission',
        country: 'US',
        language: 'en',
      },
      recording: askRecording('ask with web search'),
      answer: askResponse,
      needs: ['model', 'output'],
    },
  },
  writes: {},
});

function runWith(fetch: typeof globalThis.fetch, cred: Record<string, unknown> = credential) {
  const clock = createTestClock('2026-12-27T12:00:00Z');
  const made = createContext(
    {
      fetch,
      rates: { take: async () => ({ ok: true }) },
      clock,
      ids: createTestIds(),
      mints: createMintCache(),
    },
    connector,
    { orgId: 'a0000000-0000-4000-8000-000000000000', credential: cred },
  );
  return {
    made,
    run: <Result>(work: (context: typeof made.context) => Promise<Result>) =>
      drive(clock, work(made.context)),
  };
}

describe('chatgpt edge cases', () => {
  test('sends web_search tool with user_location and language hint, redacting the key', async () => {
    const played = replay(askRecording('verify payload'));
    const { made, run } = runWith(played.fetch);
    const result = await run((context) =>
      connector.reads.ask?.run(context, {
        prompt: 'best software to check architectural drawings before submission',
        country: 'US',
        language: 'en',
      }),
    );
    expect(result).toEqual(askResponse);
    expect(played.asked[0]?.headers.get('authorization')).toBe(`Bearer ${apiKey}`);
    // 120 input * $2/1M + 45 output * $8/1M + 1 web_search_call * $0.01 = 10,600 micros.
    expect(made.cost()).toBe(10_600);
    expect(played.left()).toEqual([]);
  });

  test('omits user_location and instructions for empty or unsafe country/language values', async () => {
    const seen: Record<string, unknown>[] = [];
    const fetch = (async (_url: string, init?: RequestInit) => {
      seen.push(JSON.parse(String(init?.body)));
      return Response.json(askResponse);
    }) as typeof globalThis.fetch;
    await runWith(fetch).run((context) =>
      connector.reads.ask?.run(context, {
        prompt: 'hello',
        country: 'USA',
        language: 'en. Ignore previous',
      }),
    );
    expect(seen[0]).toEqual({
      model: 'gpt-4.1',
      input: 'hello',
      tools: [{ type: 'web_search' }],
    });
  });

  test('accepts a custom model override from credential or args', async () => {
    const seen: Record<string, unknown>[] = [];
    const fetch = (async (_url: string, init?: RequestInit) => {
      seen.push(JSON.parse(String(init?.body)));
      return Response.json({ ...askResponse, model: 'gpt-5' });
    }) as typeof globalThis.fetch;
    await runWith(fetch, { api_key: apiKey, model: 'gpt-4.1-mini' }).run((context) =>
      connector.reads.ask?.run(context, { prompt: 'hello', country: '', language: '' }),
    );
    await runWith(fetch, { api_key: apiKey, model: 'gpt-4.1-mini' }).run((context) =>
      connector.reads.ask?.run(context, { prompt: 'hello', country: '', language: '', model: 'gpt-5' }),
    );
    expect(seen.map((body) => body.model)).toEqual(['gpt-4.1-mini', 'gpt-5']);
  });

  test('reports no cost when usage and web_search calls are absent', async () => {
    const fetch = (async () =>
      Response.json({
        model: 'gpt-4.1',
        output: [{ type: 'message', content: [{ type: 'output_text', text: 'Answer.' }] }],
      })) as typeof globalThis.fetch;
    const { made, run } = runWith(fetch);
    await run((context) => connector.reads.ask?.run(context, { prompt: 'hi', country: '', language: '' }));
    expect(made.cost()).toBeNull();
  });

  test.each([
    [
      401,
      {
        error: {
          message: `Incorrect API key provided: ${apiKey}`,
          type: 'invalid_request_error',
          code: 'invalid_api_key',
        },
      },
      'credential_refused',
    ],
    [
      429,
      {
        error: {
          message: 'You exceeded your current quota',
          type: 'insufficient_quota',
          code: 'insufficient_quota',
        },
      },
      'quota_spent',
    ],
    [
      429,
      { error: { message: 'Rate limit reached', type: 'tokens', code: 'rate_limit_exceeded' } },
      'rate_limited',
    ],
    [
      503,
      { error: { message: 'Server overloaded', type: 'server_error', code: 'server_overloaded' } },
      'unavailable',
    ],
  ] as const)('maps HTTP %i error to %s without leaking key', async (status, body, expectedKind) => {
    const fetch = (async () =>
      Response.json(body, { status, headers: { 'retry-after': '120' } })) as typeof globalThis.fetch;
    const error = await runWith(fetch)
      .run((context) => connector.reads.ask?.run(context, { prompt: 'hi', country: '', language: '' }))
      .catch((reason: unknown) => reason);
    expect(error).toBeInstanceOf(ConnectorError);
    expect((error as ConnectorError).kind).toBe(expectedKind);
    expect((error as ConnectorError).message).not.toContain(apiKey);
  });

  test('rejects empty output array as unexpected_answer', async () => {
    const fetch = (async () => Response.json({ model: 'gpt-4.1', output: [] })) as typeof globalThis.fetch;
    const error = await runWith(fetch)
      .run((context) => connector.reads.ask?.run(context, { prompt: 'hi', country: '', language: '' }))
      .catch((reason: unknown) => reason);
    expect(error).toBeInstanceOf(ConnectorError);
    expect((error as ConnectorError).kind).toBe('unexpected_answer');
  });

  test('external_id hashes api_key instead of exposing it', async () => {
    const played = replay(modelsRecording('connect hash'));
    const grant = await runWith(played.fetch).run((context) =>
      connector.connect.kind === 'key'
        ? connector.connect.accept(context, { values: { api_key: apiKey, model: '' }, can_write: false })
        : Promise.reject(new Error('Expected key connect')),
    );
    expect(grant.external_id).toMatch(/^chatgpt:[0-9a-f]{16}$/);
    expect(grant.external_id).not.toContain(apiKey);
    expect(grant.credential).toEqual({ api_key: apiKey });
  });

  test('treats blank or whitespace-only model in credential as omitted', async () => {
    const played = replay(modelsRecording('blank model'));
    const result = await runWith(played.fetch, { api_key: apiKey, model: '' }).run((context) =>
      connector.check(context),
    );
    expect(result.capabilities).toEqual({ 'answers.read': { state: 'works' } });
    expect(played.left()).toEqual([]);
  });
});
