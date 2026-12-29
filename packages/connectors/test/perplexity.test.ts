import { createTestClock, createTestIds } from '@superseo/testing';
import { describe, expect, test } from 'vitest';
import { createContext, createMintCache } from '../src/core/context.ts';
import { ConnectorError } from '../src/core/errors.ts';
import { type Recording, replay } from '../src/core/recording.ts';
import { describeConnector, drive } from '../src/core/suite.ts';
import connector from '../src/providers/perplexity/index.ts';

const api = 'https://api.perplexity.ai';
const apiKey = 'pplx-made-up-perplexity-key-000111222';
const credential = { api_key: apiKey };

const jsonHeaders = { 'content-type': 'application/json' };

const checkResponse = {
  id: 'cmpl-check',
  model: 'sonar',
  choices: [{ index: 0, message: { role: 'assistant', content: 'ok' }, finish_reason: 'length' }],
  usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2, cost: { total_cost: 0.0001 } },
};

const askResponse = {
  id: 'cmpl-001',
  model: 'sonar',
  choices: [
    {
      index: 0,
      message: {
        role: 'assistant',
        content: 'Sheetwise [1] and Draftline [2] check architectural plan sets.',
      },
      finish_reason: 'stop',
    },
  ],
  citations: ['https://site.example/guide', 'https://other.example/list'],
  search_results: [
    { url: 'https://site.example/guide', title: 'How to check a plan set', date: '2026-10-01' },
    { url: 'https://other.example/list', title: 'Best checkers', date: null },
  ],
  usage: { prompt_tokens: 14, completion_tokens: 18, total_tokens: 32, cost: { total_cost: 0.0052 } },
};

const checkRecording = (name: string): Recording => ({
  provider: 'perplexity',
  name,
  origin: 'written',
  recorded_at: null,
  source: 'https://docs.perplexity.ai/api-reference/chat-completions-post',
  exchanges: [
    {
      request: {
        method: 'POST',
        url: `${api}/chat/completions`,
        body: {
          model: 'sonar',
          max_tokens: 1,
          messages: [{ role: 'user', content: 'ok' }],
        },
      },
      response: { status: 200, headers: jsonHeaders, json: checkResponse },
    },
  ],
});

const askRecording = (name: string, body: unknown = askResponse): Recording => ({
  provider: 'perplexity',
  name,
  origin: 'written',
  recorded_at: null,
  source: 'https://docs.perplexity.ai/api-reference/chat-completions-post',
  exchanges: [
    {
      request: {
        method: 'POST',
        url: `${api}/chat/completions`,
        body: {
          model: 'sonar',
          messages: [
            { role: 'system', content: 'Respond in en.' },
            { role: 'user', content: 'best software to check architectural drawings' },
          ],
          web_search_options: { user_location: { country: 'US' } },
        },
      },
      response: { status: 200, headers: jsonHeaders, json: body },
    },
  ],
});

describeConnector(connector, {
  credential,
  check: {
    recording: checkRecording('check sonar'),
    works: ['answers.read'],
  },
  connect: {
    given: { api_key: apiKey },
    recording: checkRecording('connect sonar'),
    grant: {
      credential: { api_key: apiKey },
      external_name: 'Perplexity API',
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
      recording: askRecording('ask sonar with citations'),
      answer: askResponse,
      needs: ['model', 'choices'],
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

describe('perplexity edge cases', () => {
  test('uses Sonar chat completions endpoint, Bearer auth, and reports usage cost in micros', async () => {
    const played = replay(askRecording('verify sonar call'));
    const { made, run } = runWith(played.fetch);
    const result = await run((context) =>
      connector.reads.ask?.run(context, {
        prompt: 'best software to check architectural drawings',
        country: 'US',
        language: 'en',
      }),
    );
    expect(result).toEqual(askResponse);
    expect(played.asked[0]?.headers.get('authorization')).toBe(`Bearer ${apiKey}`);
    expect(made.cost()).toBe(5_200);
    expect(played.left()).toEqual([]);
  });

  test('omits system message and web_search_options when language/country are absent', async () => {
    const seen: Record<string, unknown>[] = [];
    const fetch = (async (_url: string, init?: RequestInit) => {
      seen.push(JSON.parse(String(init?.body)));
      return Response.json(askResponse);
    }) as typeof globalThis.fetch;
    await runWith(fetch).run((context) =>
      connector.reads.ask?.run(context, { prompt: 'hello', country: '', language: '' }),
    );
    expect(seen[0]).toEqual({
      model: 'sonar',
      messages: [{ role: 'user', content: 'hello' }],
    });
  });

  test.each([
    [401, { error: { message: `Invalid key ${apiKey}`, type: 'auth_error' } }, 'credential_refused'],
    [403, { error: { message: 'Forbidden', type: 'permission_error' } }, 'forbidden'],
    [429, { error: { message: 'Rate limit exceeded', code: 429 } }, 'rate_limited'],
    [502, { error: { message: 'Upstream failure', type: 'server_error' } }, 'unavailable'],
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

  test('rejects empty choices array as unexpected_answer', async () => {
    const fetch = (async () => Response.json({ model: 'sonar', choices: [] })) as typeof globalThis.fetch;
    const error = await runWith(fetch)
      .run((context) => connector.reads.ask?.run(context, { prompt: 'hi', country: '', language: '' }))
      .catch((reason: unknown) => reason);
    expect(error).toBeInstanceOf(ConnectorError);
    expect((error as ConnectorError).kind).toBe('unexpected_answer');
  });

  test('external_id hashes api_key instead of exposing it', async () => {
    const played = replay(checkRecording('connect hash'));
    const grant = await runWith(played.fetch).run((context) =>
      connector.connect.kind === 'key'
        ? connector.connect.accept(context, { values: { api_key: apiKey }, can_write: false })
        : Promise.reject(new Error('Expected key connect')),
    );
    expect(grant.external_id).toMatch(/^perplexity:[0-9a-f]{16}$/);
    expect(grant.external_id).not.toContain(apiKey);
  });

  test('treats blank or whitespace-only model in credential as omitted', async () => {
    const played = replay(checkRecording('blank model'));
    const result = await runWith(played.fetch, { api_key: apiKey, model: '' }).run((context) =>
      connector.check(context),
    );
    expect(result.capabilities).toEqual({ 'answers.read': { state: 'works' } });
    expect(played.left()).toEqual([]);
  });
});
