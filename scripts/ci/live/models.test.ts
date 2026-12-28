/**
 * The suite of the model adapters, on the real providers, each with its fast model (chapter 26 sections 1 and 7.5). It
 * costs a fraction of a cent. On recordings every change runs all of it: packages/llm/test/adapters.test.ts. What is
 * asked here is what only the provider itself can answer.
 *
 * The keys are ANTHROPIC_API_KEY and GEMINI_API_KEY. A provider without one is named as not checked.
 */
import { describe, expect, test } from 'vitest';
import { systemClock } from '../../../packages/api-contract/src/primitives/index.ts';
import {
  type AdapterDeps,
  embeddingDimensions,
  type GenerateRequest,
  type GenerateResult,
  type Message,
  type ModelProvider,
  type PrivatePart,
  ProviderError,
  type StreamPart,
  shapeOfJson,
} from '../../../packages/llm/src/index.ts';
import { createProviders } from '../../../packages/llm/src/registry.ts';
import { note } from './suite.ts';

const keys: Readonly<Record<string, string | undefined>> = {
  anthropic: process.env.ANTHROPIC_API_KEY || undefined,
  gemini: process.env.GEMINI_API_KEY || undefined,
};
/** One red square of 32 by 32 dots, as a PNG. */
const square = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAACAAAAAgCAIAAAD8GO2jAAAAJ0lEQVR42u3NsQkAAAjAsP7/tF7hIASyp6lTCQQCgUAgEAgEgi/BAjLD/C5w/SM9AAAAAElFTkSuQmCC',
  'base64',
);
const depsWith = (key: (provider: string) => string | null): AdapterDeps => ({
  keys: { read: async (provider) => key(provider) },
  images: { read: async () => ({ contentType: 'image/png', bytes: new Uint8Array(square) }) },
  clock: systemClock,
  fetch: globalThis.fetch,
});
const providers = createProviders(depsWith((provider) => keys[provider] ?? null));
const user = (text: string): Message => ({ role: 'user', parts: [{ type: 'text', text }] });
const textOf = ({ parts }: GenerateResult) =>
  parts.flatMap((part) => (part.type === 'text' ? [part.text] : [])).join('');
const shape = shapeOfJson({
  type: 'object',
  properties: { kind: { type: 'string', enum: ['animal', 'plant'] }, why: { type: 'string' } },
  required: ['kind', 'why'],
  additionalProperties: false,
});
const lookup = {
  name: 'lookup',
  description: 'Looks up how many inhabitants a city has. Call it once for each city.',
  schema: {
    type: 'object',
    properties: { city: { type: 'string' } },
    required: ['city'],
    additionalProperties: false,
  },
};

const kindOf = async (work: Promise<unknown>) =>
  work.then(
    () => 'no error',
    (error: unknown) => {
      if (error instanceof ProviderError) return error.kind;
      throw error;
    },
  );

describe.each(providers.map((provider) => [provider.id, provider] as const))('live: %s', (id, provider) => {
  const key = keys[id];
  if (key === undefined) {
    note(`not checked: ${id} has no key`);
    test('live: is not checked without a key', () => {});
    return;
  }
  const model = provider.models().find(({ tier }) => tier === 'fast');
  if (model === undefined) throw new Error(`${id} has no fast model`);
  const ask = (more: Partial<GenerateRequest>, of: ModelProvider = provider) =>
    of.generate({
      model: model.id,
      capabilities: model.capabilities,
      system: [{ text: 'You answer in as few words as you can.' }],
      messages: [user('What is the capital of Norway?')],
      maxOutputTokens: 2_000,
      deadlineMs: 60_000,
      trace: { organization: null, run: null, step: null, task: 'eval.grade' },
      ...more,
    });

  test('live: its key is good, and a wrong one fails without being repeated', async () => {
    expect(await provider.check()).toMatchObject({ ok: true });
    const wrong = `${key.slice(0, 7)}${'x'.repeat(32)}`;
    const other = createProviders(depsWith(() => wrong)).find((one) => one.id === id);
    const checked = await other?.check();
    expect(checked?.ok).toBe(false);
    expect(checked?.detail).not.toBe('');
    expect(checked?.detail.includes(wrong)).toBe(false);
    expect(await kindOf(ask({}, other))).toBe('auth');
  });

  test('live: a plain answer has its reason to stop and its tokens', async () => {
    const answer = await ask({});
    expect(textOf(answer)).toMatch(/oslo/i);
    expect(answer.stop).toBe('end');
    expect(answer.usage.input).toBeGreaterThan(0);
    expect(answer.usage.output).toBeGreaterThan(0);
  });

  test('live: the parts of a stream together are the answer', async () => {
    const seen: StreamPart[] = [];
    const answer = await ask({
      messages: [user('Count from one to twenty in words.')],
      stream: (part) => void seen.push(part),
    });
    expect(seen.length).toBeGreaterThan(1);
    expect(seen.map((part) => (part.type === 'text' ? part.text : '')).join('')).toBe(textOf(answer));
  });

  test('live: an answer has the shape that was asked for', async () => {
    const answer = await ask({ messages: [user('Is a birch an animal or a plant?')], output: shape.schema });
    expect(shape.check(JSON.parse(textOf(answer)))).toMatchObject({ ok: true, value: { kind: 'plant' } });
  });

  test('live: two tools are called in one turn, and their results are used', async () => {
    const question = user(
      'Look up Oslo and Bergen with the tool, both at once. Which of the two has more inhabitants?',
    );
    const first = await ask({ messages: [question], tools: [lookup] });
    const calls = first.parts.flatMap((part) => (part.type === 'tool_call' ? [part] : []));
    expect(first.stop).toBe('tool_calls');
    expect(calls).toHaveLength(2);
    const second = await ask({
      tools: [lookup],
      messages: [
        question,
        { role: 'assistant', parts: first.parts },
        {
          role: 'tool',
          parts: calls.map((call) => ({
            type: 'tool_result' as const,
            id: call.id,
            // The other way round than in the world, so that the answer shows that they were read.
            output: /bergen/i.test(JSON.stringify(call.input)) ? '900000' : '100',
          })),
        },
      ],
    });
    expect(textOf(second)).toMatch(/bergen/i);
  });

  test('live: an image goes in', async () => {
    if (!model.capabilities.images) return;
    const answer = await ask({
      messages: [
        {
          role: 'user',
          parts: [
            { type: 'image', file: 'square' },
            { type: 'text', text: 'Which colour is it?' },
          ],
        },
      ],
    });
    expect(textOf(answer)).toMatch(/red/i);
  });

  test('live: the count of the input is within 5% of what is billed', async () => {
    const messages = [user(`Which word stands here most often?\n${'heron otter birch pine '.repeat(400)}`)];
    const { inputTokens } = await provider.count({
      model: model.id,
      system: [{ text: 'You answer in as few words as you can.' }],
      messages,
      deadlineMs: 60_000,
      trace: { organization: null, run: null, step: null, task: 'eval.grade' },
    });
    const { usage } = await ask({ messages });
    const billed = usage.input + usage.cacheRead + usage.cacheWrite;
    expect(Math.abs(inputTokens - billed) / billed).toBeLessThan(0.05);
  });

  test('live: too long an input is told as such', async () => {
    const words = 'heron otter birch pine '.repeat(Math.ceil(model.capabilities.contextTokens / 3));
    expect(await kindOf(ask({ messages: [user(words)], deadlineMs: 110_000 }))).toMatch(
      /^(?:too_long|rate_limited)$/,
    );
  });

  test('live: a model that is not there is a bad request', async () => {
    expect(await kindOf(ask({ model: 'no-such-model' }))).toBe('bad_request');
  });

  test('live: the end of its time and a cancelled call are told apart', async () => {
    expect(await kindOf(ask({ deadlineMs: 1 }))).toBe('timeout');
    const stop = new AbortController();
    stop.abort();
    expect(await kindOf(ask({ signal: stop.signal }))).toBe('cancelled');
  });

  test('live: the reasoning of another model is left out', async () => {
    const theirs: PrivatePart = {
      type: 'private',
      provider: 'another',
      model: 'another',
      data: { text: 'hidden' },
    };
    const answer = await ask({
      messages: [
        user('Remember the word heron.'),
        { role: 'assistant', parts: [theirs, { type: 'text', text: 'I will.' }] },
        user('Which word was it?'),
      ],
    });
    expect(textOf(answer)).toMatch(/heron/i);
  });

  test('live: the same text has the same vector, of the size that was asked for', async () => {
    const embedding = provider.models().find(({ capabilities }) => capabilities.embeddings);
    if (provider.embed === undefined || embedding === undefined) return;
    const { vectors } = await provider.embed({
      model: embedding.id,
      texts: ['A crawler for logs', 'A crawler for logs'],
      dimensions: embeddingDimensions,
      deadlineMs: 60_000,
    });
    const [one = [], two = []] = vectors;
    expect(one).toHaveLength(embeddingDimensions);
    const dot = one.reduce((sum, value, at) => sum + value * (two[at] ?? 0), 0);
    const size = (vector: number[]) => Math.sqrt(vector.reduce((sum, value) => sum + value * value, 0));
    expect(dot / (size(one) * size(two))).toBeGreaterThan(0.9999);
  });
});
