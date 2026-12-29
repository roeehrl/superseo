import { createTestClock, createTestIds } from '@superseo/testing';
import { describe, expect, test } from 'vitest';
import { createContext, createMintCache } from '../src/core/context.ts';
import { ConnectorError } from '../src/core/errors.ts';
import { type Recording, replay } from '../src/core/recording.ts';
import { describeConnector, drive } from '../src/core/suite.ts';
import connector from '../src/providers/gemini/index.ts';

const api = 'https://generativelanguage.googleapis.com/v1beta';
const apiKey = 'AIzaSyMadeUpGeminiKey000111222333';
const credential = { api_key: apiKey };

const jsonHeaders = { 'content-type': 'application/json' };

const modelsResponse = {
  models: [{ name: 'models/gemini-2.5-flash', displayName: 'Gemini 2.5 Flash' }],
};

const askResponse = {
  modelVersion: 'gemini-2.5-flash',
  candidates: [
    {
      content: {
        role: 'model',
        parts: [
          { text: 'Thinking about plan checking tools...', thought: true },
          { text: 'Sheetwise and Plancheck are two tools mentioned in recent guides.' },
        ],
      },
      groundingMetadata: {
        webSearchQueries: ['best plan set checker', 'architectural drawing QA'],
        groundingChunks: [
          { web: { uri: 'https://site.example/guide', title: 'How to check a plan set' } },
          { web: { uri: 'https://other.example/list', title: 'Best checkers' } },
        ],
        groundingSupports: [
          {
            segment: { startIndex: 0, endIndex: 23, text: 'Sheetwise and Plancheck' },
            groundingChunkIndices: [0, 1],
          },
        ],
      },
    },
  ],
  usageMetadata: { promptTokenCount: 25, candidatesTokenCount: 40, totalTokenCount: 65 },
};

const modelsRecording = (name: string): Recording => ({
  provider: 'gemini',
  name,
  origin: 'written',
  recorded_at: null,
  source: 'https://ai.google.dev/api/models',
  exchanges: [
    {
      request: { method: 'GET', url: `${api}/models?pageSize=1` },
      response: { status: 200, headers: jsonHeaders, json: modelsResponse },
    },
  ],
});

const askRecording = (name: string, body: unknown = askResponse): Recording => ({
  provider: 'gemini',
  name,
  origin: 'written',
  recorded_at: null,
  source: 'https://ai.google.dev/api/generate-content',
  exchanges: [
    {
      request: {
        method: 'POST',
        url: `${api}/models/gemini-2.5-flash:generateContent`,
        body: {
          contents: [{ role: 'user', parts: [{ text: 'best software to check architectural drawings' }] }],
          systemInstruction: { parts: [{ text: 'Respond in en. Assume the user is in US.' }] },
          tools: [{ google_search: {} }],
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
      external_name: 'Gemini API',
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
      recording: askRecording('ask with google search grounding'),
      answer: askResponse,
      needs: ['modelVersion', 'candidates'],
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

describe('gemini edge cases', () => {
  test('sends api_key in x-goog-api-key header, never in URL query, and records cost in micros', async () => {
    const played = replay(askRecording('verify header auth'));
    const { made, run } = runWith(played.fetch);
    const result = await run((context) =>
      connector.reads.ask?.run(context, {
        prompt: 'best software to check architectural drawings',
        country: 'US',
        language: 'en',
      }),
    );
    expect(result).toEqual(askResponse);
    expect(played.asked[0]?.headers.get('x-goog-api-key')).toBe(apiKey);
    expect(played.asked[0]?.request.url).not.toContain(apiKey);
    // 25 * $0.30/1M + 40 * $2.50/1M + 1 grounded request * $0.035 = 35,107.5 -> 35,108 micros.
    expect(made.cost()).toBe(35_108);
    expect(played.left()).toEqual([]);
  });

  test('maps API_KEY_INVALID (even with HTTP 400) to credential_refused for customer keys', async () => {
    const fetch = (async () =>
      Response.json(
        {
          error: {
            code: 400,
            message: `API key not valid: ${apiKey}`,
            status: 'INVALID_ARGUMENT',
            details: [{ '@type': 'type.googleapis.com/google.rpc.ErrorInfo', reason: 'API_KEY_INVALID' }],
          },
        },
        { status: 400 },
      )) as typeof globalThis.fetch;
    const error = await runWith(fetch)
      .run((context) => connector.reads.ask?.run(context, { prompt: 'hi', country: '', language: '' }))
      .catch((reason: unknown) => reason);
    expect(error).toBeInstanceOf(ConnectorError);
    expect((error as ConnectorError).kind).toBe('credential_refused');
    expect((error as ConnectorError).code).toBe('API_KEY_INVALID');
    expect((error as ConnectorError).message).not.toContain(apiKey);
  });

  test('parses retryDelay from RESOURCE_EXHAUSTED into retry_at', async () => {
    const date = 'Sun, 27 Dec 2026 12:00:00 GMT';
    const fetch = (async () =>
      Response.json(
        {
          error: {
            code: 429,
            message: 'Quota exceeded',
            status: 'RESOURCE_EXHAUSTED',
            details: [{ '@type': 'type.googleapis.com/google.rpc.RetryInfo', retryDelay: '90s' }],
          },
        },
        { status: 429, headers: { date } },
      )) as typeof globalThis.fetch;
    const error = await runWith(fetch)
      .run((context) => connector.reads.ask?.run(context, { prompt: 'hi', country: '', language: '' }))
      .catch((reason: unknown) => reason);
    expect(error).toBeInstanceOf(ConnectorError);
    expect((error as ConnectorError).kind).toBe('rate_limited');
    expect((error as ConnectorError).retry_at?.toISOString()).toBe('2026-12-27T12:01:30.000Z');
  });

  test('reports no cost when usageMetadata and webSearchQueries are absent', async () => {
    const fetch = (async () =>
      Response.json({
        modelVersion: 'gemini-2.5-flash',
        candidates: [{ content: { parts: [{ text: 'Answer.' }] } }],
      })) as typeof globalThis.fetch;
    const { made, run } = runWith(fetch);
    await run((context) => connector.reads.ask?.run(context, { prompt: 'hi', country: '', language: '' }));
    expect(made.cost()).toBeNull();
  });

  test('rejects invalid model names to prevent path traversal', () => {
    expect(connector.reads.ask?.args.safeParse({ prompt: 'hi', model: '../other' }).success).toBe(false);
    expect(connector.reads.ask?.args.safeParse({ prompt: 'hi', model: 'gemini-2.5-pro' }).success).toBe(true);
  });

  test('rejects empty candidates array as unexpected_answer', async () => {
    const fetch = (async () =>
      Response.json({ modelVersion: 'gemini-2.5-flash', candidates: [] })) as typeof globalThis.fetch;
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
    expect(grant.external_id).toMatch(/^gemini:[0-9a-f]{16}$/);
    expect(grant.external_id).not.toContain(apiKey);
  });

  test('treats blank or whitespace-only model in credential as omitted', async () => {
    const played = replay(modelsRecording('blank model'));
    const result = await runWith(played.fetch, { api_key: apiKey, model: '   ' }).run((context) =>
      connector.check(context),
    );
    expect(result.capabilities).toEqual({ 'answers.read': { state: 'works' } });
    expect(played.left()).toEqual([]);
  });
});
