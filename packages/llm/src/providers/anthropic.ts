/** Anthropic, on its official SDK: the Messages API, its batches and its token counting. */
import Anthropic, {
  APIConnectionError,
  APIConnectionTimeoutError,
  APIError,
  APIUserAbortError,
} from '@anthropic-ai/sdk';
import { transformJSONSchema } from '@anthropic-ai/sdk/lib/transform-json-schema';
import { catalogueModels } from '../catalogue.ts';
import {
  type AdapterDeps,
  type AssistantPart,
  type BatchOutcome,
  type GenerateRequest,
  type GenerateResult,
  type JsonSchema,
  type Message,
  type ModelProvider,
  noUsage,
  ProviderError,
  type ProviderErrorKind,
  type StopReason,
  type Usage,
} from '../provider.ts';
import { isRecursive, nodesOf, shapeInWords } from '../schema.ts';
import { createKeyedClient, messageWithout } from './shared.ts';

const id = 'anthropic';
const baseURL = 'https://api.anthropic.com';
/** The provider takes no more marks than this in one request, the one on the conversation among them. */
const mostCacheMarks = 4;
/** The provider's limits on the shapes it holds a model to. Above them a shape is asked for in words. */
const mostOptional = 24;
const mostUnions = 16;
const mostStrictTools = 20;
/** Enough for reasoning and a long answer, where the caller set no limit. */
const defaultMaxTokens = 16_000;
const imageTypes = ['image/jpeg', 'image/png', 'image/gif', 'image/webp'] as const;

type Params = Anthropic.MessageCreateParamsNonStreaming;

export function createAnthropicProvider(deps: AdapterDeps): ModelProvider {
  const models = catalogueModels(id);
  const client = createKeyedClient(
    id,
    deps.keys,
    // Everything the SDK would otherwise look for in the environment is said here.
    (apiKey) =>
      new Anthropic({ apiKey, authToken: null, baseURL, fetch: deps.fetch, maxRetries: 0, logLevel: 'off' }),
  );
  const now = () => deps.clock.now().getTime();

  async function paramsOf(request: GenerateRequest): Promise<Params> {
    const can =
      request.capabilities ?? models.find((model) => model.id === request.model)?.capabilities ?? undefined;
    const system: Anthropic.TextBlockParam[] = cacheMarks(request);
    const params: Params = {
      model: request.model,
      max_tokens: Math.min(request.maxOutputTokens ?? defaultMaxTokens, can?.maxOutputTokens ?? Infinity),
      messages: await messagesOf(request),
    };
    if (can === undefined || can.effortLevels.length > 0) params.thinking = { type: 'adaptive' };
    if (request.effort !== undefined && (can === undefined || can.effortLevels.includes(request.effort))) {
      params.output_config = { effort: request.effort };
    }
    if (request.output !== undefined) {
      if (can?.structuredOutput !== false && canBeHeldTo(request.output)) {
        params.output_config = {
          ...params.output_config,
          format: { type: 'json_schema', schema: transformJSONSchema(request.output) },
        };
      } else {
        system.push({ type: 'text', text: shapeInWords(request.output) });
      }
    }
    if (system.length > 0) params.system = system;
    if (request.tools !== undefined && request.tools.length > 0) {
      let strict = 0;
      params.tools = request.tools.map((tool) => {
        const held =
          tool.strict === true &&
          can?.strictTools !== false &&
          strict < mostStrictTools &&
          canBeHeldTo(tool.schema);
        if (held) strict += 1;
        return {
          name: tool.name,
          description: tool.description,
          input_schema: (held
            ? transformJSONSchema(tool.schema)
            : { ...tool.schema, type: 'object' }) as Anthropic.Tool.InputSchema,
          ...(held ? { strict: true } : {}),
        };
      });
    }
    // In a loop with tools the whole conversation comes again with the next call, so it is kept too.
    const marked = system.filter((block) => block.cache_control).length;
    if (marked < mostCacheMarks && request.messages.some((message) => message.role === 'tool')) {
      params.cache_control = { type: 'ephemeral' };
    }
    return params;
  }

  async function messagesOf(request: GenerateRequest): Promise<Anthropic.MessageParam[]> {
    const messages: Anthropic.MessageParam[] = [];
    const add = (role: 'user' | 'assistant', content: Anthropic.ContentBlockParam[]) => {
      if (content.length === 0) return;
      const last = messages.at(-1);
      // The provider wants the two roles in turn, and tool results come in the user's.
      if (last?.role === role && Array.isArray(last.content)) last.content.push(...content);
      else messages.push({ role, content });
    };
    for (const message of request.messages) add(...(await contentOf(message, request)));
    return messages;
  }

  async function contentOf(
    message: Message,
    request: GenerateRequest,
  ): Promise<['user' | 'assistant', Anthropic.ContentBlockParam[]]> {
    if (message.role === 'tool') {
      return [
        'user',
        message.parts.map((part) => ({
          type: 'tool_result',
          tool_use_id: part.id,
          content: part.output,
          ...(part.isError ? { is_error: true } : {}),
        })),
      ];
    }
    if (message.role === 'assistant') {
      const blocks: Anthropic.ContentBlockParam[] = [];
      for (const part of message.parts) {
        if (part.type === 'text') {
          if (part.text.trim() !== '') blocks.push({ type: 'text', text: part.text });
        } else if (part.type === 'tool_call') {
          blocks.push({ type: 'tool_use', id: part.id, name: part.name, input: part.input });
        } else if (part.provider === id && part.model === request.model) {
          blocks.push(part.data as Anthropic.ContentBlockParam);
        }
      }
      return ['assistant', blocks];
    }
    const blocks: Anthropic.ContentBlockParam[] = [];
    for (const part of message.parts) {
      if (part.type === 'text') {
        if (part.text.trim() !== '') blocks.push({ type: 'text', text: part.text });
        continue;
      }
      const image = await deps.images.read(part.file, request.trace.organization);
      const type = imageTypes.find((known) => known === image.contentType);
      if (type === undefined) {
        throw new ProviderError('bad_request', `An image of the type ${image.contentType} cannot be read`);
      }
      blocks.push({
        type: 'image',
        source: { type: 'base64', media_type: type, data: Buffer.from(image.bytes).toString('base64') },
      });
    }
    return ['user', blocks];
  }

  /**
   * The provider answers an input over the model's context with an ordinary bad request, whose words may
   * change. So its size is asked for, which costs nothing.
   */
  async function isTooLong(sdk: Anthropic, params: Params, request: GenerateRequest): Promise<boolean> {
    const can =
      request.capabilities ?? models.find((model) => model.id === request.model)?.capabilities ?? null;
    if (can === null) return false;
    try {
      const { input_tokens } = await countOf(sdk, params, request.deadlineMs);
      return input_tokens + params.max_tokens > can.contextTokens;
    } catch {
      return false;
    }
  }

  const provider: ModelProvider = {
    id,
    models: () => models,

    async generate(request) {
      const sdk = await client();
      const params = await paramsOf(request);
      const started = now();
      const stream = sdk.messages.stream(params, {
        timeout: request.deadlineMs,
        ...(request.signal ? { signal: request.signal } : {}),
      });
      const { stream: onPart } = request;
      if (onPart !== undefined) {
        stream.on('text', (text) => onPart({ type: 'text', text }));
        stream.on('contentBlock', (block) => {
          if (block.type === 'tool_use') {
            onPart({
              type: 'tool_call',
              call: { type: 'tool_call', id: block.id, name: block.name, input: block.input },
            });
          }
        });
      }
      let message: Anthropic.Message;
      try {
        message = await stream.finalMessage();
      } catch (error) {
        const usage = stream.currentMessage === undefined ? undefined : usageOf(stream.currentMessage.usage);
        const failure = await failureOf(error, {
          usage,
          requestId: stream.request_id,
          nowMs: now(),
          tooLong: () => isTooLong(sdk, params, request),
        });
        throw failure;
      }
      return resultOf(message, request.model, stream.request_id ?? null, now() - started);
    },

    async count(request) {
      const sdk = await client();
      try {
        const { input_tokens } = await countOf(sdk, await paramsOf(request), request.deadlineMs);
        return { inputTokens: input_tokens };
      } catch (error) {
        throw await failureOf(error, {});
      }
    },

    async check() {
      const started = now();
      try {
        const sdk = await client();
        await sdk.models.list({ limit: 1 }, { timeout: 10_000 });
        return { ok: true, detail: 'The key is accepted', ms: now() - started };
      } catch (error) {
        const failure = await failureOf(error, { nowMs: now() });
        const key = await deps.keys.read(id).catch(() => null);
        return { ok: false, detail: messageWithout(key, failure), ms: now() - started };
      }
    },

    batch: {
      async submit(items) {
        const sdk = await client();
        const requests = await Promise.all(
          items.map(async (item) => ({ custom_id: item.id, params: await paramsOf(item.request) })),
        );
        try {
          return (await sdk.messages.batches.create({ requests })).id;
        } catch (error) {
          throw await failureOf(error, {});
        }
      },
      async read(batch) {
        const sdk = await client();
        try {
          const state = await sdk.messages.batches.retrieve(batch);
          if (state.processing_status !== 'ended') return null;
          const outcomes = new Map<string, BatchOutcome>();
          for await (const { custom_id, result } of await sdk.messages.batches.results(batch)) {
            outcomes.set(custom_id, batchOutcome(result));
          }
          return outcomes;
        } catch (error) {
          throw await failureOf(error, {});
        }
      },
      async cancel(batch) {
        const sdk = await client();
        try {
          await sdk.messages.batches.cancel(batch);
        } catch (error) {
          throw await failureOf(error, {});
        }
      },
    },
  };
  return provider;
}

function countOf(sdk: Anthropic, params: Params, timeout: number) {
  const { model, messages, system, tools, thinking, output_config } = params;
  return sdk.messages.countTokens(
    {
      model,
      messages,
      ...(system === undefined ? {} : { system }),
      ...(tools === undefined ? {} : { tools: tools as Anthropic.MessageCountTokensTool[] }),
      ...(thinking === undefined ? {} : { thinking }),
      ...(output_config === undefined ? {} : { output_config }),
    },
    { timeout },
  );
}

/** Marks the last blocks that ask for it, and leaves one mark for the conversation. */
function cacheMarks(request: GenerateRequest): Anthropic.TextBlockParam[] {
  const blocks = request.system.filter((block) => block.text.trim() !== '');
  const marked = blocks.flatMap((block, index) => (block.cache ? [index] : [])).slice(1 - mostCacheMarks);
  return blocks.map((block, index) => ({
    type: 'text',
    text: block.text,
    ...(marked.includes(index) ? { cache_control: { type: 'ephemeral' as const } } : {}),
  }));
}

/**
 * Whether the provider can hold a model to this shape. It closes every object, so one whose keys are not
 * known beforehand would always come back empty.
 */
function canBeHeldTo(schema: JsonSchema): boolean {
  if (schema.type !== 'object' || isRecursive(schema)) return false;
  let optional = 0;
  let unions = 0;
  for (const node of nodesOf(schema)) {
    const typed = ['type', 'enum', 'const', '$ref', 'anyOf', 'oneOf', 'allOf'].some((key) => key in node);
    if (!typed || 'prefixItems' in node || 'patternProperties' in node) return false;
    if (Array.isArray(node.anyOf) || Array.isArray(node.oneOf) || Array.isArray(node.type)) unions += 1;
    if (node.type === 'object') {
      const open = node.additionalProperties !== undefined && node.additionalProperties !== false;
      if (open || node.properties === undefined) return false;
      const required = Array.isArray(node.required) ? node.required.length : 0;
      optional += Object.keys(node.properties as object).length - required;
    }
  }
  return optional <= mostOptional && unions <= mostUnions;
}

function usageOf(usage: Anthropic.Usage): Usage {
  const reasoning = usage.output_tokens_details?.thinking_tokens ?? 0;
  return {
    input: usage.input_tokens,
    output: Math.max(0, usage.output_tokens - reasoning),
    cacheRead: usage.cache_read_input_tokens ?? 0,
    cacheWrite: usage.cache_creation_input_tokens ?? 0,
    reasoning,
  };
}

const stops: Partial<Record<Anthropic.StopReason, StopReason>> = {
  end_turn: 'end',
  stop_sequence: 'end',
  pause_turn: 'end',
  tool_use: 'tool_calls',
  max_tokens: 'length',
  refusal: 'refused',
};

function resultOf(
  message: Anthropic.Message,
  model: string,
  requestId: string | null,
  ms: number,
): GenerateResult {
  const usage = usageOf(message.usage);
  if (message.stop_reason === 'model_context_window_exceeded') {
    throw new ProviderError('too_long', 'The answer ran into the end of the context', { usage, requestId });
  }
  if (message.stop_reason === 'schema_enforcement_failed') {
    throw new ProviderError('invalid_output', 'The model did not keep to the shape', { usage, requestId });
  }
  const parts: AssistantPart[] = [];
  for (const block of message.content) {
    if (block.type === 'text') parts.push({ type: 'text', text: block.text });
    else if (block.type === 'tool_use') {
      parts.push({ type: 'tool_call', id: block.id, name: block.name, input: block.input });
    } else if (block.type === 'thinking' || block.type === 'redacted_thinking') {
      parts.push({ type: 'private', provider: id, model, data: block });
    }
  }
  return { parts, stop: stops[message.stop_reason ?? 'end_turn'] ?? 'end', usage, requestId, ms };
}

function batchOutcome(result: Anthropic.Messages.MessageBatchResult): BatchOutcome {
  if (result.type === 'succeeded') {
    try {
      return { ok: true, result: resultOf(result.message, result.message.model, result.message.id, 0) };
    } catch (error) {
      const failure = error as ProviderError;
      return {
        ok: false,
        kind: failure.kind,
        detail: failure.message,
        usage: failure.usage ?? noUsage,
      };
    }
  }
  if (result.type === 'errored') {
    const { type, message } = result.error.error;
    return { ok: false, kind: kindOfType(type), detail: message, usage: noUsage };
  }
  return result.type === 'canceled'
    ? { ok: false, kind: 'cancelled', detail: 'The batch was cancelled', usage: noUsage }
    : { ok: false, kind: 'timeout', detail: 'The batch ran out of time', usage: noUsage };
}

function kindOfType(type: string | null): ProviderErrorKind {
  switch (type) {
    case 'authentication_error':
    case 'permission_error':
    // A bill that is not paid stops every call, as a rejected key does.
    case 'billing_error':
      return 'auth';
    case 'rate_limit_error':
      return 'rate_limited';
    case 'timeout_error':
      return 'timeout';
    case 'overloaded_error':
    case 'api_error':
      return 'overloaded';
    default:
      return 'bad_request';
  }
}

const spendLimits: readonly string[] = [
  'enforced_spend_limit_reached',
  'contract_spend_limit_reached',
  'linked_organization_spend_limit_reached',
];
const spendLimitWords =
  /\breached your specified api usage limits\b|\bcredit balance is too low\b|\bspend limit reached\b/i;
const spendLimitReset = /\bregain access on (\d{4}-\d{2}-\d{2}) at (\d{2}:\d{2}) UTC\b/i;

function spendLimitRetryMs(words: string, nowMs: number): number {
  const minMs = 15 * 60_000;
  const maxMs = 24 * 3_600_000;
  const match = spendLimitReset.exec(words);
  if (match?.[1] === undefined || match[2] === undefined) return minMs;
  const target = Date.parse(`${match[1]}T${match[2]}:00Z`);
  if (!Number.isFinite(target)) return minMs;
  return Math.max(minMs, Math.min(maxMs, target - nowMs));
}

async function failureOf(
  error: unknown,
  known: {
    usage?: Usage | undefined;
    requestId?: string | null | undefined;
    nowMs?: number | undefined;
    tooLong?: () => Promise<boolean>;
  },
): Promise<ProviderError> {
  if (error instanceof ProviderError) return error;
  const detail = { usage: known.usage, requestId: known.requestId };
  if (error instanceof APIUserAbortError) {
    return new ProviderError('cancelled', 'The call was cancelled', detail);
  }
  if (error instanceof APIConnectionTimeoutError) {
    return new ProviderError('timeout', 'The provider did not answer in time', detail);
  }
  if (error instanceof APIConnectionError) {
    return new ProviderError('overloaded', 'The provider could not be reached', detail);
  }
  if (!(error instanceof APIError)) {
    // The SDK's own word for an answer it could not put together, such as half a JSON value.
    return new ProviderError('overloaded', `The answer broke off: ${(error as Error).message}`, detail);
  }
  const { status, type, errorCode, apiMessage, message } = error;
  const said = { ...detail, requestId: error.requestID ?? known.requestId };
  const words = apiMessage ?? message;
  if ((errorCode !== null && spendLimits.includes(errorCode)) || spendLimitWords.test(words)) {
    const retryAfterMs = known.nowMs === undefined ? 15 * 60_000 : spendLimitRetryMs(words, known.nowMs);
    return new ProviderError('auth', words, { ...said, retryAfterMs });
  }
  if (status === 401 || status === 402 || status === 403) return new ProviderError('auth', words, said);
  if (status === 413) return new ProviderError('too_long', words, said);
  if (status === 408 || status === 504) return new ProviderError('timeout', words, said);
  if (status === 429) {
    return new ProviderError('rate_limited', words, { ...said, retryAfterMs: retryAfter(error.headers) });
  }
  if (status === 400 && (await known.tooLong?.())) return new ProviderError('too_long', words, said);
  // An error inside a stream comes with no status.
  if (status === undefined) return new ProviderError(kindOfType(type), words, said);
  return new ProviderError(status >= 500 ? 'overloaded' : 'bad_request', words, said);
}

function retryAfter(headers: Headers | undefined): number | undefined {
  const seconds = Number(headers?.get('retry-after') ?? Number.NaN);
  return Number.isFinite(seconds) && seconds >= 0 ? seconds * 1000 : undefined;
}
