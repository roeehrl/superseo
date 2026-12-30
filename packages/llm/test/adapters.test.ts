/** The suite every provider adapter passes: chapter 26 section 7.5, against recorded answers. */
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { readAnswer } from '../src/answer.ts';
import type {
  AdapterDeps,
  GenerateRequest,
  Message,
  ModelProvider,
  ProviderErrorKind,
  StreamPart,
} from '../src/provider.ts';
import { ProviderError } from '../src/provider.ts';
import { createAnthropicProvider } from '../src/providers/anthropic.ts';
import { createGeminiProvider } from '../src/providers/gemini.ts';
import { shapeOf } from '../src/schema.ts';
import {
  type Answer,
  anthropicError,
  anthropicStart,
  anthropicStream,
  createRecorded,
  geminiChunk,
  geminiError,
  geminiStream,
  geminiText,
  goodKey,
  hanging,
  jsonAnswer,
} from './recorded.ts';

const shape = shapeOf(z.object({ kind: z.enum(['yes', 'no']), why: z.string().max(200) }));
const lookup = {
  name: 'lookup',
  description: 'Looks a thing up',
  schema: { type: 'object', properties: { word: { type: 'string' } }, required: ['word'] },
  strict: true,
};
const user = (text: string): Message => ({ role: 'user', parts: [{ type: 'text', text }] });

interface Recordings {
  id: string;
  model: string;
  other: string;
  create(deps: AdapterDeps): ModelProvider;
  plain(): Answer;
  shaped(json: string): Answer;
  twoTools(): Answer;
  refusal(): Answer;
  cutOff(): Answer;
  begins: string;
  reasoning(): Answer;
  /** Whether a request carries the reasoning of `reasoning()`. */
  hasReasoning(body: unknown): boolean;
  errors: [ProviderErrorKind, () => Answer[], retryAfterMs?: number][];
  count(tokens: number): Answer;
  models(): Answer;
  badKey(): Answer;
  imageOf(body: unknown): unknown;
}

const recordings: Recordings[] = [
  {
    id: 'anthropic',
    model: 'claude-sonnet-5-6',
    other: 'claude-opus-5-6',
    create: createAnthropicProvider,
    plain: () =>
      anthropicStream([{ type: 'text', text: 'Hello there, friend' }], 'end_turn', {
        start: { cache_read_input_tokens: 40, cache_creation_input_tokens: 10 },
        end: { output_tokens: 20, output_tokens_details: { thinking_tokens: 5 } },
      }),
    shaped: (json) => anthropicStream([{ type: 'text', text: json }], 'end_turn'),
    twoTools: () =>
      anthropicStream(
        [
          { type: 'tool_use', id: 'a', name: 'lookup', input: { word: 'one' } },
          { type: 'tool_use', id: 'b', name: 'lookup', input: { word: 'two' } },
        ],
        'tool_use',
      ),
    refusal: () => anthropicStream([], 'refusal'),
    cutOff: () => anthropicStream([{ type: 'text', text: '{"kind":' }], 'max_tokens'),
    begins: anthropicStart(),
    reasoning: () =>
      anthropicStream(
        [
          { type: 'thinking', thinking: '', signature: 'secret-signature' },
          { type: 'text', text: 'Done' },
        ],
        'end_turn',
      ),
    hasReasoning: (body) => JSON.stringify(body).includes('secret-signature'),
    errors: [
      ['rate_limited', () => [anthropicError(429, 'rate_limit_error', 'Slow', { 'retry-after': '7' })], 7000],
      ['overloaded', () => [anthropicError(529, 'overloaded_error', 'Busy')]],
      ['overloaded', () => [anthropicError(500, 'api_error', 'Broken')]],
      ['auth', () => [anthropicError(401, 'authentication_error', 'invalid x-api-key')]],
      ['auth', () => [anthropicError(402, 'billing_error', 'Unpaid')]],
      [
        'auth',
        () => [
          anthropicError(
            400,
            'invalid_request_error',
            'You have reached your specified API usage limits. You will regain access on 2027-01-01 at 00:00 UTC.',
          ),
        ],
      ],
      ['timeout', () => [anthropicError(504, 'timeout_error', 'Late')]],
      ['too_long', () => [anthropicError(413, 'invalid_request_error', 'Too large')]],
      [
        'too_long',
        () => [
          anthropicError(400, 'invalid_request_error', 'The words of this may change'),
          jsonAnswer({ input_tokens: 1_200_000 }),
        ],
      ],
      [
        'bad_request',
        () => [
          anthropicError(400, 'invalid_request_error', 'messages: wrong'),
          jsonAnswer({ input_tokens: 90 }),
        ],
      ],
      ['too_long', () => [anthropicStream([{ type: 'text', text: 'a' }], 'model_context_window_exceeded')]],
      ['invalid_output', () => [anthropicStream([], 'schema_enforcement_failed')]],
    ],
    count: (tokens) => jsonAnswer({ input_tokens: tokens }),
    models: () => jsonAnswer({ data: [], has_more: false, first_id: null, last_id: null }),
    badKey: () => anthropicError(401, 'authentication_error', `invalid x-api-key ${goodKey}`),
    imageOf: (body) => (body as { messages: { content: unknown[] }[] }).messages[0]?.content[1],
  },
  {
    id: 'gemini',
    model: 'gemini-helium',
    other: 'gemini-4-carbon',
    create: createGeminiProvider,
    plain: () =>
      geminiStream(
        geminiChunk([{ text: 'Hello ' }]),
        geminiChunk([{ text: 'there, friend' }], 'STOP', {
          promptTokenCount: 150,
          cachedContentTokenCount: 40,
          candidatesTokenCount: 15,
          thoughtsTokenCount: 5,
        }),
      ),
    shaped: (json) => geminiStream(geminiChunk([{ text: json }], 'STOP')),
    twoTools: () =>
      geminiStream(
        geminiChunk(
          [
            { functionCall: { id: 'a', name: 'lookup', args: { word: 'one' } }, thoughtSignature: 'sig' },
            { functionCall: { id: 'b', name: 'lookup', args: { word: 'two' } } },
          ],
          'STOP',
        ),
      ),
    refusal: () =>
      geminiStream({ promptFeedback: { blockReason: 'SAFETY' }, usageMetadata: { promptTokenCount: 9 } }),
    cutOff: () => geminiStream(geminiChunk([{ text: '{"kind":' }], 'MAX_TOKENS')),
    begins: geminiText(geminiChunk([{ text: 'He' }])),
    reasoning: () =>
      geminiStream(
        geminiChunk([{ text: 'Done' }]),
        geminiChunk([{ text: '', thoughtSignature: 'secret-signature' }], 'STOP'),
      ),
    hasReasoning: (body) => JSON.stringify(body).includes('secret-signature'),
    errors: [
      [
        'rate_limited',
        () => [
          geminiError(429, 'RESOURCE_EXHAUSTED', 'Slow', [
            { '@type': 'type.googleapis.com/google.rpc.RetryInfo', retryDelay: '7s' },
          ]),
        ],
        7000,
      ],
      ['overloaded', () => [geminiError(503, 'UNAVAILABLE', 'Busy')]],
      ['auth', () => [geminiError(403, 'PERMISSION_DENIED', 'No')]],
      [
        'auth',
        () => [geminiError(400, 'INVALID_ARGUMENT', 'API key not valid', [{ reason: 'API_KEY_INVALID' }])],
      ],
      ['timeout', () => [geminiError(504, 'DEADLINE_EXCEEDED', 'Late')]],
      [
        'too_long',
        () => [
          geminiError(
            400,
            'INVALID_ARGUMENT',
            'The input token count (2000000) exceeds the maximum number of tokens allowed (1048576).',
          ),
        ],
      ],
      ['bad_request', () => [geminiError(400, 'INVALID_ARGUMENT', 'Unknown field')]],
      ['invalid_output', () => [geminiStream(geminiChunk([], 'MALFORMED_FUNCTION_CALL'))]],
      ['overloaded', () => [geminiStream(geminiChunk([{ text: 'Half' }]))]],
    ],
    count: (tokens) => jsonAnswer({ totalTokens: tokens }),
    models: () => jsonAnswer({ models: [] }),
    badKey: () =>
      geminiError(400, 'INVALID_ARGUMENT', `API key ${goodKey} not valid`, [{ reason: 'API_KEY_INVALID' }]),
    imageOf: (body) => (body as { contents: { parts: unknown[] }[] }).contents[0]?.parts[1],
  },
];

async function failureOf(work: Promise<unknown>): Promise<ProviderError> {
  try {
    await work;
  } catch (error) {
    expect(error).toBeInstanceOf(ProviderError);
    return error as ProviderError;
  }
  throw new Error('It did not fail');
}

describe.each(recordings)('the adapter of $id', (recorded) => {
  const setUp = (options?: { key?: string | null }) => {
    const wire = createRecorded(options);
    return { ...wire, provider: recorded.create(wire.deps) };
  };
  const request = (more: Partial<GenerateRequest> = {}): GenerateRequest => ({
    model: recorded.model,
    system: [{ text: 'Be brief', cache: true }],
    messages: [user('Hi')],
    deadlineMs: 5_000,
    trace: { organization: null, run: null, step: null, task: 'chat.reply' },
    ...more,
  });

  it('gives a plain answer with its reason to stop and every token counted once', async () => {
    const { provider, answer, sent } = setUp();
    answer(recorded.plain());
    const result = await provider.generate(request());
    expect(result.parts).toEqual([{ type: 'text', text: 'Hello there, friend' }]);
    expect(result.stop).toBe('end');
    expect(result.usage).toMatchObject({ cacheRead: 40, output: 15, reasoning: 5 });
    expect(result.usage.input + result.usage.cacheRead + result.usage.cacheWrite).toBe(150);
    expect(result.requestId).not.toBeUndefined();
    expect(sent).toHaveLength(1);
  });

  it('streams the parts in order, and together they are the answer', async () => {
    const { provider, answer } = setUp();
    answer(recorded.plain(), recorded.twoTools());
    const parts: StreamPart[] = [];
    await provider.generate(request({ stream: (part) => parts.push(part) }));
    expect(parts.length).toBeGreaterThan(1);
    expect(parts.map((part) => (part.type === 'text' ? part.text : '')).join('')).toBe('Hello there, friend');
    parts.length = 0;
    await provider.generate(request({ tools: [lookup], stream: (part) => parts.push(part) }));
    expect(parts.map((part) => part.type === 'tool_call' && part.call.id)).toEqual(['a', 'b']);
  });

  it('asks for a shape, and no half-formed answer is used', async () => {
    const { provider, answer, sent } = setUp();
    answer(
      recorded.shaped('{"kind":"yes","why":"so"}'),
      recorded.shaped('{"kind":"maybe"}'),
      recorded.cutOff(),
    );
    const asked = { output: shape };
    const good = await provider.generate(request({ output: shape.schema }));
    expect(readAnswer(good, asked).output).toEqual({ kind: 'yes', why: 'so' });
    expect(JSON.stringify(sent[0]?.body)).toContain('"enum":["yes","no"]');
    const wrong = await provider.generate(request({ output: shape.schema }));
    expect(() => readAnswer(wrong, asked)).toThrow(ProviderError);
    const half = await provider.generate(request({ output: shape.schema }));
    expect(half.stop).toBe('length');
    expect(() => readAnswer(half, asked)).toThrow('cut off');
  });

  it('asks in words for a shape the provider cannot hold a model to', async () => {
    const { provider, answer, sent } = setUp();
    interface Tree {
      name: string;
      under: Tree[];
    }
    const tree: z.ZodType<Tree> = z.lazy(() => z.object({ name: z.string(), under: z.array(tree) }));
    answer(recorded.shaped('{"name":"a","under":[]}'));
    await provider.generate(request({ output: shapeOf(tree).schema }));
    expect(JSON.stringify(sent[0]?.body)).toContain('Answer with one JSON value and nothing else');
  });

  it('calls two tools in one turn and goes on with their results', async () => {
    const { provider, answer, sent } = setUp();
    answer(recorded.twoTools(), recorded.plain());
    const first = await provider.generate(request({ tools: [lookup] }));
    expect(first.stop).toBe('tool_calls');
    expect(readAnswer(first, { tools: [lookup] }).toolCalls.map((call) => call.input)).toEqual([
      { word: 'one' },
      { word: 'two' },
    ]);
    await provider.generate(
      request({
        tools: [lookup],
        messages: [
          user('Hi'),
          { role: 'assistant', parts: first.parts },
          {
            role: 'tool',
            parts: [
              { type: 'tool_result', id: 'a', output: 'found one' },
              { type: 'tool_result', id: 'b', output: 'no such word', isError: true },
            ],
          },
        ],
      }),
    );
    const body = JSON.stringify(sent[1]?.body);
    expect(body).toContain('found one');
    expect(body).toContain('no such word');
    // Calls before results, as both providers want them.
    expect(body.indexOf('"two"')).toBeLessThan(body.indexOf('found one'));
  });

  it('refuses the input of a tool that does not fit', async () => {
    const { provider, answer } = setUp();
    answer(recorded.twoTools());
    const result = await provider.generate(request({ tools: [lookup] }));
    const strict = { ...lookup, schema: { ...lookup.schema, properties: { word: { type: 'number' } } } };
    expect(() => readAnswer(result, { tools: [strict] })).toThrow('does not fit its schema');
    expect(() => readAnswer(result, { tools: [] })).toThrow('no tool named lookup');
  });

  it.each(recorded.errors)('tells %s', async (kind, answers, retryAfterMs) => {
    const { provider, answer } = setUp();
    answer(...answers());
    const failure = await failureOf(provider.generate(request()));
    expect(failure.kind).toBe(kind);
    if (retryAfterMs !== undefined) expect(failure.retryAfterMs).toBe(retryAfterMs);
  });

  it('tells a provider that cannot be reached, and never tries again by itself', async () => {
    const { provider, sent } = setUp();
    expect((await failureOf(provider.generate(request()))).kind).toBe('overloaded');
    expect(sent).toHaveLength(1);
  });

  it('takes a refusal for a refusal', async () => {
    const { provider, answer } = setUp();
    answer(recorded.refusal());
    const result = await provider.generate(request());
    expect(result.stop).toBe('refused');
    expect(() => readAnswer(result, {})).toThrow('refused');
  });

  it('leaves out a setting the model does not take', async () => {
    const { provider, answer, sent } = setUp();
    const info = provider.models().find((model) => model.id === recorded.model);
    if (info === undefined) throw new Error('The model is not in the catalogue');
    answer(recorded.plain(), recorded.plain());
    await provider.generate(request({ effort: 'high' }));
    expect(JSON.stringify(sent[0]?.body)).toMatch(/"(effort|thinkingLevel)":"(high|HIGH)"/);
    await provider.generate(
      request({ effort: 'high', capabilities: { ...info.capabilities, effortLevels: [] } }),
    );
    expect(JSON.stringify(sent[1]?.body)).not.toMatch(/effort|thinking/);
    expect(JSON.stringify(sent[1]?.body)).not.toMatch(/temperature|budget/i);
  });

  it('sends private reasoning back to its own model only', async () => {
    const { provider, answer, sent } = setUp();
    answer(recorded.reasoning(), recorded.plain(), recorded.plain());
    const first = await provider.generate(request());
    expect(first.parts.some((part) => part.type === 'private')).toBe(true);
    const messages: Message[] = [user('Hi'), { role: 'assistant', parts: first.parts }, user('Go on')];
    await provider.generate(request({ messages }));
    await provider.generate(request({ messages, model: recorded.other }));
    expect(recorded.hasReasoning(sent[1]?.body)).toBe(true);
    expect(recorded.hasReasoning(sent[2]?.body)).toBe(false);
  });

  it('stops when it is cancelled', async () => {
    const { provider, answer } = setUp();
    answer(hanging(recorded.begins));
    const stop = new AbortController();
    const work = failureOf(provider.generate(request({ signal: stop.signal })));
    await new Promise((resolve) => setImmediate(resolve));
    await new Promise((resolve) => setImmediate(resolve));
    stop.abort();
    const failure = await work;
    expect(failure.kind).toBe('cancelled');
    // What was used until then goes to the ledger.
    expect(failure.usage?.input).toBe(100);
  });

  it('shows an image', async () => {
    const { provider, answer, sent } = setUp();
    answer(recorded.plain());
    const parts = [
      { type: 'text' as const, text: 'Look' },
      { type: 'image' as const, file: 'f1' },
    ];
    await provider.generate(request({ messages: [{ role: 'user', parts }] }));
    expect(JSON.stringify(recorded.imageOf(sent[0]?.body))).toContain('AQID');
  });

  it('counts the input with its instructions and its tools', async () => {
    const { provider, answer, sent } = setUp();
    answer(recorded.count(321));
    expect(await provider.count(request({ tools: [lookup] }))).toEqual({ inputTokens: 321 });
    const body = JSON.stringify(sent[0]?.body);
    expect(body).toContain('Be brief');
    expect(body).toContain('lookup');
  });

  it('checks its key and never repeats it', async () => {
    const { provider, answer, sent } = setUp();
    answer(recorded.models(), recorded.badKey());
    expect(await provider.check()).toMatchObject({ ok: true });
    const bad = await provider.check();
    expect(bad.ok).toBe(false);
    expect(bad.detail).not.toContain(goodKey);
    expect(sent.every((one) => !one.url.includes(goodKey))).toBe(true);
    const without = setUp({ key: null });
    expect(await without.provider.check()).toMatchObject({
      ok: false,
      detail: expect.stringContaining('No key'),
    });
    expect(without.sent).toHaveLength(0);
  });
});

describe('Anthropic alone', () => {
  const setUp = () => {
    const wire = createRecorded();
    return { ...wire, provider: createAnthropicProvider(wire.deps) };
  };
  const request = (more: Partial<GenerateRequest> = {}): GenerateRequest => ({
    model: 'claude-opus-5-6',
    system: [],
    messages: [user('Hi')],
    deadlineMs: 5_000,
    trace: { organization: null, run: null, step: null, task: 'chat.reply' },
    ...more,
  });

  it('marks the cached beginnings, never more than the provider takes', async () => {
    const { provider, answer, sent } = setUp();
    answer(anthropicStream([{ type: 'text', text: 'ok' }], 'end_turn'));
    const system = ['a', 'b', 'c', 'd', 'e'].map((text) => ({ text, cache: true }));
    await provider.generate(request({ system: [...system, { text: 'today' }] }));
    const marks = ((sent[0]?.body.system ?? []) as { text: string; cache_control?: object }[])
      .filter((block) => block.cache_control)
      .map((block) => block.text);
    expect(marks).toEqual(['c', 'd', 'e']);
    expect(sent[0]?.body).toMatchObject({ thinking: { type: 'adaptive' }, stream: true });
  });

  it('sends a batch and reads each outcome', async () => {
    const { provider, answer, sent } = setUp();
    const base = { id: 'b1', type: 'message_batch', results_url: 'https://api.anthropic.com/r' };
    const message = {
      id: 'msg_2',
      type: 'message',
      role: 'assistant',
      model: 'claude-opus-5-6',
      content: [{ type: 'text', text: 'ok' }],
      stop_reason: 'end_turn',
      usage: { input_tokens: 5, output_tokens: 2 },
    };
    const lines = [
      { custom_id: 'one', result: { type: 'succeeded', message } },
      { custom_id: 'two', result: { type: 'expired' } },
      {
        custom_id: 'three',
        result: {
          type: 'errored',
          error: { type: 'error', error: { type: 'overloaded_error', message: 'x' } },
        },
      },
    ];
    answer(
      jsonAnswer({ ...base, processing_status: 'in_progress' }),
      jsonAnswer({ ...base, processing_status: 'in_progress' }),
      jsonAnswer({ ...base, processing_status: 'ended' }),
      jsonAnswer({ ...base, processing_status: 'ended' }),
      new Response(lines.map((line) => JSON.stringify(line)).join('\n'), {
        headers: { 'content-type': 'application/x-jsonl' },
      }),
    );
    const { batch } = provider;
    if (batch === undefined) throw new Error('No batches');
    const name = await batch.submit([{ id: 'one', request: request() }]);
    expect(sent[0]?.body.requests[0]).toMatchObject({
      custom_id: 'one',
      params: { model: 'claude-opus-5-6' },
    });
    expect(await batch.read(name)).toBeNull();
    const outcomes = await batch.read(name);
    expect(outcomes?.get('one')).toMatchObject({ ok: true, result: { usage: { input: 5, output: 2 } } });
    expect(outcomes?.get('two')).toMatchObject({ ok: false, kind: 'timeout' });
    expect(outcomes?.get('three')).toMatchObject({ ok: false, kind: 'overloaded' });
  });
});

describe('Gemini alone', () => {
  const setUp = () => {
    const wire = createRecorded();
    return { ...wire, provider: createGeminiProvider(wire.deps) };
  };
  const request = (more: Partial<GenerateRequest> = {}): GenerateRequest => ({
    model: 'gemini-helium',
    system: [],
    messages: [user('Hi')],
    deadlineMs: 5_000,
    trace: { organization: null, run: null, step: null, task: 'chat.reply' },
    ...more,
  });

  it('says of a tool call without a signature that another model made it', async () => {
    const { provider, answer, sent } = setUp();
    answer(geminiStream(geminiChunk([{ text: 'ok' }], 'STOP')));
    await provider.generate(
      request({
        tools: [lookup],
        messages: [
          user('Hi'),
          {
            role: 'assistant',
            parts: [{ type: 'tool_call', id: 'a', name: 'lookup', input: { word: 'x' } }],
          },
          { role: 'tool', parts: [{ type: 'tool_result', id: 'a', output: 'found' }] },
        ],
      }),
    );
    const [, model, result] = sent[0]?.body.contents ?? [];
    expect(model.parts[0].thoughtSignature).toBe('skip_thought_signature_validator');
    expect(result.parts[0].functionResponse).toMatchObject({ id: 'a', name: 'lookup' });
    expect(sent[0]?.body.toolConfig.functionCallingConfig.mode).toBe('VALIDATED');
  });

  it('embeds each text by itself, in the size asked for', async () => {
    const { provider, answer, sent } = setUp();
    const vectors = {
      embeddings: [{ values: [1, 0] }, { values: [0, 1] }],
      usageMetadata: { promptTokenCount: 6 },
    };
    answer(jsonAnswer(vectors), jsonAnswer({ embeddings: [{ values: [1, 0, 0] }] }));
    const embed = { model: 'gemini-embedding-2', dimensions: 2, deadlineMs: 5_000 };
    const result = await provider.embed?.({ ...embed, texts: ['a', 'b'] });
    expect(result?.vectors).toEqual([
      [1, 0],
      [0, 1],
    ]);
    expect(result?.usage.input).toBe(6);
    expect(sent[0]?.body.requests).toHaveLength(2);
    expect(JSON.stringify(sent[0]?.body)).toContain('"outputDimensionality":2');
    await expect(provider.embed?.({ ...embed, texts: ['a'] })).rejects.toThrow('other vectors');
  });

  it('sends a batch and reads each outcome', async () => {
    const { provider, answer, sent } = setUp();
    const { batch } = provider;
    if (batch === undefined) throw new Error('No batches');
    const running = {
      name: 'batches/1',
      metadata: { state: 'BATCH_STATE_RUNNING', model: 'models/gemini-helium' },
    };
    const done = {
      ...running,
      metadata: {
        ...running.metadata,
        state: 'BATCH_STATE_SUCCEEDED',
        output: {
          inlinedResponses: {
            inlinedResponses: [
              { metadata: { key: 'one' }, response: geminiChunk([{ text: 'ok' }], 'STOP') },
              { metadata: { key: 'two' }, error: { code: 14, message: 'Busy' } },
            ],
          },
        },
      },
    };
    answer(jsonAnswer(running), jsonAnswer(running), jsonAnswer(done));
    const name = await batch.submit([{ id: 'one', request: request() }]);
    expect(name).toBe('batches/1');
    expect(JSON.stringify(sent[0]?.body)).toContain('"key":"one"');
    expect(await batch.read(name)).toBeNull();
    const outcomes = await batch.read(name);
    expect(outcomes?.get('one')).toMatchObject({ ok: true, result: { usage: { input: 100, output: 20 } } });
    expect(outcomes?.get('two')).toMatchObject({ ok: false, kind: 'overloaded' });
  });

  it('falls back to JSON-in-words when the output schema exceeds the serving state limit', async () => {
    const { provider, answer, sent } = setUp();
    answer(
      geminiError(
        400,
        'INVALID_ARGUMENT',
        'The specified schema produces a constraint that has too many states for serving.',
      ),
      geminiStream(geminiChunk([{ text: '{"kind":"yes","why":"so"}' }], 'STOP')),
    );
    const result = await provider.generate(request({ output: shape.schema }));
    expect(readAnswer(result, { output: shape }).output).toEqual({ kind: 'yes', why: 'so' });
    expect(sent).toHaveLength(2);
    const retryBody = JSON.stringify(sent[1]?.body);
    expect(retryBody).not.toContain('responseJsonSchema');
    expect(retryBody).toContain('"responseMimeType":"application/json"');
    expect(retryBody).toContain('Answer with one JSON value and nothing else');
  });

  it('skips responseJsonSchema up front when an output schema has more than 24 properties', async () => {
    const { provider, answer, sent } = setUp();
    const wideShape = shapeOf(
      z.strictObject(Object.fromEntries(Array.from({ length: 25 }, (_, i) => [`field_${i}`, z.string()]))),
    );
    const payload = Object.fromEntries(Array.from({ length: 25 }, (_, i) => [`field_${i}`, `v${i}`]));
    answer(geminiStream(geminiChunk([{ text: JSON.stringify(payload) }], 'STOP')));
    const result = await provider.generate(request({ output: wideShape.schema }));
    expect(readAnswer(result, { output: wideShape }).output).toEqual(payload);
    expect(sent).toHaveLength(1);
    const body = JSON.stringify(sent[0]?.body);
    expect(body).not.toContain('responseJsonSchema');
    expect(body).toContain('"responseMimeType":"application/json"');
    expect(body).toContain('Answer with one JSON value and nothing else');
  });
});
