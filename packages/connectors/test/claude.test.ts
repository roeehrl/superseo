import { createTestClock, createTestIds } from '@superseo/testing';
import { describe, expect, test } from 'vitest';
import { createContext, createMintCache } from '../src/core/context.ts';
import { ConnectorError } from '../src/core/errors.ts';
import { type Recording, replay } from '../src/core/recording.ts';
import { describeConnector, drive } from '../src/core/suite.ts';
import connector from '../src/providers/claude/index.ts';

const api = 'https://api.anthropic.com/v1';
const apiKey = 'sk-ant-api03-made-up-claude-key-000111222';
const credential = { api_key: apiKey };

const jsonHeaders = { 'content-type': 'application/json' };

const modelsResponse = {
  data: [{ id: 'claude-sonnet-5-6', display_name: 'Claude Sonnet 5.6', type: 'model' }],
  has_more: false,
};

const askResponse = {
  id: 'msg_01abc',
  type: 'message',
  role: 'assistant',
  model: 'claude-sonnet-5-6',
  content: [
    {
      type: 'server_tool_use',
      id: 'srvtoolu_1',
      name: 'web_search',
      input: { query: 'best plan set checker' },
    },
    {
      type: 'web_search_tool_result',
      tool_use_id: 'srvtoolu_1',
      content: [
        { type: 'web_search_result', url: 'https://site.example/guide', title: 'How to check a plan set' },
        { type: 'web_search_result', url: 'https://other.example/list', title: 'Best checkers' },
      ],
    },
    {
      type: 'text',
      text: 'Sheetwise and Plancheck are commonly recommended.',
      citations: [
        {
          type: 'web_search_result_location',
          url: 'https://site.example/guide',
          title: 'How to check a plan set',
          cited_text: 'Sheetwise checks sheet numbers.',
        },
      ],
    },
  ],
  stop_reason: 'end_turn',
  usage: { input_tokens: 180, output_tokens: 60 },
};

const modelsRecording = (name: string): Recording => ({
  provider: 'claude',
  name,
  origin: 'written',
  recorded_at: null,
  source: 'https://docs.anthropic.com/en/api/models-list',
  exchanges: [
    {
      request: { method: 'GET', url: `${api}/models?limit=1` },
      response: { status: 200, headers: jsonHeaders, json: modelsResponse },
    },
  ],
});

const askRecording = (name: string, body: unknown = askResponse): Recording => ({
  provider: 'claude',
  name,
  origin: 'written',
  recorded_at: null,
  source: 'https://docs.anthropic.com/en/api/messages',
  exchanges: [
    {
      request: {
        method: 'POST',
        url: `${api}/messages`,
        body: {
          model: 'claude-sonnet-5-6',
          max_tokens: 2048,
          system: 'Respond in en.',
          messages: [{ role: 'user', content: 'best software to check architectural drawings' }],
          tools: [
            {
              type: 'web_search_20250305',
              name: 'web_search',
              max_uses: 5,
              user_location: { type: 'approximate', country: 'US' },
            },
          ],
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
      external_name: 'Anthropic API',
      can_write: false,
      resources: [],
    },
  },
  reads: {
    ask: {
      args: {
        prompt: 'best software to check architectural drawings',
        country: 'US',
        language: 'en',
      },
      recording: askRecording('ask with web search'),
      answer: askResponse,
      needs: ['model', 'content'],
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

describe('claude edge cases', () => {
  test('sets x-api-key and anthropic-version headers and records cost in micros', async () => {
    const played = replay(askRecording('verify headers'));
    const { made, run } = runWith(played.fetch);
    const result = await run((context) =>
      connector.reads.ask?.run(context, {
        prompt: 'best software to check architectural drawings',
        country: 'US',
        language: 'en',
      }),
    );
    expect(result).toEqual(askResponse);
    expect(played.asked[0]?.headers.get('x-api-key')).toBe(apiKey);
    expect(played.asked[0]?.headers.get('anthropic-version')).toBe('2023-06-01');
    // 180 input * $2/1M + 60 output * $10/1M + 1 web_search * $0.01 = 10,960 micros.
    expect(made.cost()).toBe(10_960);
    expect(played.left()).toEqual([]);
  });

  test('accepts web_search_tool_result error object without failing schema validation', async () => {
    const withToolError = {
      model: 'claude-sonnet-5-6',
      content: [
        { type: 'server_tool_use', id: 's1', name: 'web_search', input: { query: 'test' } },
        {
          type: 'web_search_tool_result',
          tool_use_id: 's1',
          content: { type: 'web_search_tool_result_error', error_code: 'max_uses_exceeded' },
        },
        { type: 'text', text: 'Here is what I know.' },
      ],
    };
    const fetch = (async () => Response.json(withToolError)) as typeof globalThis.fetch;
    const result = await runWith(fetch).run((context) =>
      connector.reads.ask?.run(context, { prompt: 'hi', country: '', language: '' }),
    );
    expect(result).toEqual(withToolError);
  });

  test('prefers usage.server_tool_use.web_search_requests and skips cost when usage and searches are absent', async () => {
    const withCount = {
      model: 'claude-sonnet-5-6',
      content: [{ type: 'text', text: 'Answer.' }],
      usage: { input_tokens: 100, output_tokens: 50, server_tool_use: { web_search_requests: 2 } },
    };
    const first = runWith((async () => Response.json(withCount)) as typeof globalThis.fetch);
    await first.run((context) =>
      connector.reads.ask?.run(context, { prompt: 'hi', country: '', language: '' }),
    );
    // 100 * 2 + 50 * 10 + 2 * 10,000 = 20,700 micros.
    expect(first.made.cost()).toBe(20_700);

    const second = runWith((async () =>
      Response.json({
        model: 'claude-sonnet-5-6',
        content: [{ type: 'text', text: 'Answer.' }],
      })) as typeof globalThis.fetch);
    await second.run((context) =>
      connector.reads.ask?.run(context, { prompt: 'hi', country: '', language: '' }),
    );
    expect(second.made.cost()).toBeNull();
  });

  test.each([
    [
      401,
      { type: 'error', error: { type: 'authentication_error', message: `Invalid key ${apiKey}` } },
      'credential_refused',
    ],
    [403, { type: 'error', error: { type: 'permission_error', message: 'Not allowed' } }, 'forbidden'],
    [
      429,
      { type: 'error', error: { type: 'rate_limit_error', message: 'Too many requests' } },
      'rate_limited',
    ],
    [
      529,
      { type: 'error', error: { type: 'overloaded_error', message: 'Anthropic is temporarily overloaded' } },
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

  test('rejects empty content array as unexpected_answer', async () => {
    const fetch = (async () =>
      Response.json({ model: 'claude-sonnet-5-6', content: [] })) as typeof globalThis.fetch;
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
        ? connector.connect.accept(context, { values: { api_key: apiKey }, can_write: false })
        : Promise.reject(new Error('Expected key connect')),
    );
    expect(grant.external_id).toMatch(/^claude:[0-9a-f]{16}$/);
    expect(grant.external_id).not.toContain(apiKey);
  });

  test('treats blank or whitespace-only model in credential as omitted', async () => {
    const played = replay(modelsRecording('blank model'));
    const result = await runWith(played.fetch, { api_key: apiKey, model: '  ' }).run((context) =>
      connector.check(context),
    );
    expect(result.capabilities).toEqual({ 'answers.read': { state: 'works' } });
    expect(played.left()).toEqual([]);
  });
});
