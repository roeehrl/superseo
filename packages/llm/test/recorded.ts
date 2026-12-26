/** The providers' own wire format, as their API references write it. Nothing here reaches the network. */
import { createTestClock } from '@superseo/testing/clock';
import type { AdapterDeps, ProviderKeys } from '../src/provider.ts';

export interface Sent {
  url: string;
  method: string;
  headers: Headers;
  // biome-ignore lint/suspicious/noExplicitAny: the body of a request is read field by field
  body: any;
}
export type Answer = Response | ((signal: AbortSignal | null | undefined) => Promise<Response>);

export const goodKey = 'key-that-works-1234567890';

export function createRecorded(options: { key?: string | null } = {}) {
  const sent: Sent[] = [];
  const answers: Answer[] = [];
  const keys: ProviderKeys = { read: async () => (options.key === undefined ? goodKey : options.key) };
  const fetch: typeof globalThis.fetch = async (input, init) => {
    const request = input instanceof Request ? input : undefined;
    const text = typeof init?.body === 'string' ? init.body : '';
    sent.push({
      url: request?.url ?? String(input),
      method: init?.method ?? 'GET',
      headers: new Headers(init?.headers),
      body: text === '' ? undefined : JSON.parse(text),
    });
    const answer = answers.shift();
    if (answer === undefined) throw new TypeError('fetch failed');
    return typeof answer === 'function' ? answer(init?.signal) : answer;
  };
  const deps: AdapterDeps = {
    keys,
    fetch,
    clock: createTestClock(),
    images: { read: async () => ({ contentType: 'image/png', bytes: new Uint8Array([1, 2, 3]) }) },
  };
  return { deps, sent, answer: (...next: Answer[]) => answers.push(...next) };
}

export const jsonAnswer = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } });

const sse = (text: string) => new Response(text, { headers: { 'content-type': 'text/event-stream' } });

/** An answer whose beginning arrives and that then hangs until it is cancelled. */
export const hanging =
  (beginning: string): Answer =>
  async (signal) =>
    new Response(
      new ReadableStream({
        start(controller) {
          controller.enqueue(new TextEncoder().encode(beginning));
          signal?.addEventListener('abort', () =>
            controller.error(new DOMException('Aborted', 'AbortError')),
          );
        },
      }),
      { headers: { 'content-type': 'text/event-stream' } },
    );

const event = (type: string, data: object) =>
  `event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`;

export interface AnthropicBlock {
  type: string;
  [key: string]: unknown;
}
const anthropicUsage = {
  input_tokens: 100,
  cache_creation_input_tokens: 0,
  cache_read_input_tokens: 0,
  output_tokens: 1,
};

export const anthropicStart = (usage: object = {}) =>
  event('message_start', {
    message: {
      id: 'msg_1',
      type: 'message',
      role: 'assistant',
      model: 'claude-sonnet-5-6',
      content: [],
      stop_reason: null,
      stop_sequence: null,
      usage: { ...anthropicUsage, ...usage },
    },
  });

export function anthropicStream(
  blocks: AnthropicBlock[],
  stop: string,
  usage: { start?: object; end?: object } = {},
) {
  let text = anthropicStart(usage.start);
  blocks.forEach((block, index) => {
    if (block.type === 'text') {
      text += event('content_block_start', { index, content_block: { type: 'text', text: '' } });
      for (const piece of String(block.text).match(/.{1,6}/gs) ?? []) {
        text += event('content_block_delta', { index, delta: { type: 'text_delta', text: piece } });
      }
    } else if (block.type === 'tool_use') {
      text += event('content_block_start', { index, content_block: { ...block, input: {} } });
      text += event('content_block_delta', {
        index,
        delta: { type: 'input_json_delta', partial_json: JSON.stringify(block.input) },
      });
    } else {
      text += event('content_block_start', { index, content_block: { ...block, signature: '' } });
      text += event('content_block_delta', {
        index,
        delta: { type: 'signature_delta', signature: block.signature },
      });
    }
    text += event('content_block_stop', { index });
  });
  text += event('message_delta', {
    delta: { stop_reason: stop, stop_sequence: null },
    usage: { output_tokens: 20, ...usage.end },
  });
  return sse(text + event('message_stop', {}));
}

export const anthropicError = (
  status: number,
  type: string,
  message: string,
  headers: Record<string, string> = {},
) => jsonAnswer({ type: 'error', error: { type, message }, request_id: 'req_1' }, status, headers);

export const geminiChunk = (parts: object[], finishReason?: string, usage?: object) => ({
  candidates: [{ content: { role: 'model', parts }, ...(finishReason ? { finishReason } : {}), index: 0 }],
  usageMetadata: { promptTokenCount: 100, candidatesTokenCount: 20, ...usage },
  modelVersion: 'gemini-helium',
  responseId: 'resp_1',
});

export const geminiText = (...chunks: object[]) =>
  chunks.map((chunk) => `data: ${JSON.stringify(chunk)}\n\n`).join('');
export const geminiStream = (...chunks: object[]) => sse(geminiText(...chunks));

export const geminiError = (status: number, name: string, message: string, details: object[] = []) =>
  jsonAnswer({ error: { code: status, message, status: name, details } }, status);
