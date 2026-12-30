/** Gemini, on Google's official SDK: generateContent, its batches, its token counting and its embeddings. */
import {
  ApiError,
  type Content,
  FinishReason,
  FunctionCallingConfigMode,
  type GenerateContentConfig,
  type GenerateContentResponse,
  GoogleGenAI,
  JobState,
  type Part,
  ThinkingLevel,
} from '@google/genai';
import { catalogueModels } from '../catalogue.ts';
import {
  type AdapterDeps,
  type AssistantPart,
  type BatchOutcome,
  type Effort,
  type GenerateRequest,
  type GenerateResult,
  type JsonSchema,
  type ModelProvider,
  noUsage,
  ProviderError,
  type ProviderErrorKind,
  type StopReason,
  type StreamPart,
  type Usage,
} from '../provider.ts';
import { isRecursive, nodesOf, shapeInWords } from '../schema.ts';
import { createKeyedClient, messageWithout } from './shared.ts';

const id = 'gemini';
const baseUrl = 'https://generativelanguage.googleapis.com';
/**
 * The provider refuses a tool call of the history that has no signature. This one, from its own guide, says
 * that the call was made by another model.
 */
const signatureOfAnother = 'skip_thought_signature_validator';
/** How many texts one embedding request takes. */
const textsAtOnce = 100;
const mostProperties = 24;
const mostOptional = 24;
const mostUnions = 16;
const complexSchemaWords =
  /too many states for serving|schema produces a constraint|exceeds the maximum allowed nesting depth/i;

const thinkingLevels: Record<Effort, ThinkingLevel> = {
  low: ThinkingLevel.LOW,
  medium: ThinkingLevel.MEDIUM,
  high: ThinkingLevel.HIGH,
};

/** A signature belongs to the part it came on, or stands alone at the end of an answer. */
interface Signature {
  signature: string;
  on: 'previous' | 'none';
}

export function createGeminiProvider(deps: AdapterDeps): ModelProvider {
  const models = catalogueModels(id);
  const client = createKeyedClient(
    id,
    deps.keys,
    // Everything the SDK would otherwise look for in the environment is said here.
    (apiKey) =>
      new GoogleGenAI({
        apiKey,
        vertexai: false,
        apiVersion: 'v1beta',
        httpOptions: { baseUrl, fetch: deps.fetch, retryOptions: { attempts: 1 } },
      }),
  );
  const now = () => deps.clock.now().getTime();
  const capabilitiesOf = (request: GenerateRequest) =>
    request.capabilities ?? models.find((model) => model.id === request.model)?.capabilities;

  function configOf(request: GenerateRequest, options?: { wordsOnly?: boolean }): GenerateContentConfig {
    const can = capabilitiesOf(request);
    const config: GenerateContentConfig = {};
    const system = request.system.map((block) => block.text).filter((text) => text.trim() !== '');
    if (request.maxOutputTokens !== undefined) {
      config.maxOutputTokens = Math.min(request.maxOutputTokens, can?.maxOutputTokens ?? Infinity);
    }
    if (request.effort !== undefined && (can === undefined || can.effortLevels.includes(request.effort))) {
      config.thinkingConfig = { thinkingLevel: thinkingLevels[request.effort] };
    }
    if (request.output !== undefined) {
      const schema =
        options?.wordsOnly === true || can?.structuredOutput === false ? null : schemaFor(request.output);
      if (schema === null) {
        system.push(shapeInWords(request.output));
        if (can?.structuredOutput !== false) config.responseMimeType = 'application/json';
      } else {
        config.responseMimeType = 'application/json';
        config.responseJsonSchema = schema;
      }
    }
    if (system.length > 0) config.systemInstruction = { parts: system.map((text) => ({ text })) };
    if (request.tools !== undefined && request.tools.length > 0) {
      const functionDeclarations = request.tools.map((tool) => ({
        name: tool.name,
        description: tool.description,
        parametersJsonSchema: schemaFor(tool.schema) ?? tool.schema,
      }));
      config.tools = [{ functionDeclarations }];
      const strict = can?.strictTools !== false && request.tools.some((tool) => tool.strict === true);
      if (strict)
        config.toolConfig = { functionCallingConfig: { mode: FunctionCallingConfigMode.VALIDATED } };
    }
    return config;
  }

  async function contentsOf(request: GenerateRequest): Promise<Content[]> {
    const contents: Content[] = [];
    const names = new Map<string, string>();
    const add = (role: 'user' | 'model', parts: Part[]) => {
      if (parts.length === 0) return;
      const last = contents.at(-1);
      if (last?.role === role && last.parts !== undefined) last.parts.push(...parts);
      else contents.push({ role, parts });
    };
    for (const message of request.messages) {
      if (message.role === 'assistant') {
        for (const part of message.parts) if (part.type === 'tool_call') names.set(part.id, part.name);
        add('model', assistantParts(message.parts, request.model));
      } else if (message.role === 'tool') {
        add(
          'user',
          message.parts.map((part) => ({
            functionResponse: {
              id: part.id,
              name: names.get(part.id) ?? 'tool',
              response: part.isError ? { error: part.output } : { output: part.output },
            },
          })),
        );
      } else {
        const parts: Part[] = [];
        for (const part of message.parts) {
          if (part.type === 'text') {
            if (part.text !== '') parts.push({ text: part.text });
            continue;
          }
          const image = await deps.images.read(part.file, request.trace.organization);
          const data = Buffer.from(image.bytes).toString('base64');
          parts.push({ inlineData: { mimeType: image.contentType, data } });
        }
        add('user', parts);
      }
    }
    return contents;
  }

  const provider: ModelProvider = {
    id,
    models: () => models,

    async generate(request) {
      const sdk = await client();
      const started = now();
      const contents = await contentsOf(request);
      const runStream = async (wordsOnly: boolean) => {
        const answer = createAnswer(request.model, request.stream);
        try {
          const stream = await sdk.models.generateContentStream({
            model: request.model,
            contents,
            config: {
              ...configOf(request, { wordsOnly }),
              httpOptions: { timeout: request.deadlineMs },
              ...(request.signal ? { abortSignal: request.signal } : {}),
            },
          });
          for await (const chunk of stream) {
            request.signal?.throwIfAborted();
            answer.add(chunk);
          }
        } catch (error) {
          if (
            !wordsOnly &&
            request.output !== undefined &&
            answer.usage() === undefined &&
            error instanceof ApiError &&
            error.status === 400 &&
            complexSchemaWords.test(error.message)
          ) {
            return null;
          }
          throw failureOf(error, request.signal, answer.usage(), answer.requestId());
        }
        return answer;
      };
      const answer = (await runStream(false)) ?? (await runStream(true));
      if (answer === null) throw new ProviderError('bad_request', 'The schema could not be served');
      return answer.result(now() - started);
    },

    async embed(request) {
      const sdk = await client();
      const started = now();
      const vectors: number[][] = [];
      let input = 0;
      try {
        for (let from = 0; from < request.texts.length; from += textsAtOnce) {
          const texts = request.texts.slice(from, from + textsAtOnce);
          const prefix = request.model.startsWith('gemini-embedding-2')
            ? 'task: sentence similarity | query: '
            : '';
          // Each text is a content of its own. Plain strings would be read as the parts of one.
          const contents = texts.map((text) => ({ parts: [{ text: `${prefix}${text}` }] }));
          const answer = await sdk.models.embedContent({
            model: request.model,
            contents,
            config: {
              outputDimensionality: request.dimensions,
              httpOptions: { timeout: request.deadlineMs },
              ...(request.signal ? { abortSignal: request.signal } : {}),
            },
          });
          const got = (answer.embeddings ?? []).map((embedding) => embedding.values ?? []);
          if (got.length !== texts.length || got.some((vector) => vector.length !== request.dimensions)) {
            throw new ProviderError(
              'invalid_output',
              'The provider answered with other vectors than asked for',
            );
          }
          vectors.push(...got);
          input += answer.usageMetadata?.promptTokenCount ?? estimateTokens(texts);
        }
      } catch (error) {
        throw failureOf(error, request.signal, { ...noUsage, input }, null);
      }
      return { vectors, usage: { ...noUsage, input }, requestId: null, ms: now() - started };
    },

    async count(request) {
      const sdk = await client();
      const config = configOf(request);
      const contents = await contentsOf(request);
      // The provider's counter takes no instructions and no tools apart, so their text is counted with the rest.
      const beside = [
        ...((config.systemInstruction as Content | undefined)?.parts ?? []),
        ...(config.tools === undefined ? [] : [{ text: JSON.stringify(config.tools) }]),
        ...(config.responseJsonSchema === undefined
          ? []
          : [{ text: JSON.stringify(config.responseJsonSchema) }]),
      ];
      try {
        const answer = await sdk.models.countTokens({
          model: request.model,
          contents: beside.length === 0 ? contents : [{ role: 'user', parts: beside }, ...contents],
          config: { httpOptions: { timeout: request.deadlineMs } },
        });
        return { inputTokens: answer.totalTokens ?? 0 };
      } catch (error) {
        throw failureOf(error, request.signal, undefined, null);
      }
    },

    async check() {
      const started = now();
      try {
        const sdk = await client();
        await sdk.models.list({ config: { pageSize: 1, httpOptions: { timeout: 10_000 } } });
        return { ok: true, detail: 'The key is accepted', ms: now() - started };
      } catch (error) {
        const failure = failureOf(error, undefined, undefined, null);
        const key = await deps.keys.read(id).catch(() => null);
        return { ok: false, detail: messageWithout(key, failure), ms: now() - started };
      }
    },

    batch: {
      async submit(items) {
        const sdk = await client();
        const model = items[0]?.request.model;
        if (model === undefined) throw new ProviderError('bad_request', 'A batch holds at least one request');
        const src = await Promise.all(
          items.map(async ({ id: key, request }) => ({
            contents: await contentsOf(request),
            config: configOf(request),
            metadata: { key },
          })),
        );
        try {
          const job = await sdk.batches.create({ model, src, config: { displayName: 'evaluation' } });
          if (job.name === undefined) throw new ProviderError('overloaded', 'The batch was given no name');
          return job.name;
        } catch (error) {
          throw failureOf(error, undefined, undefined, null);
        }
      },
      async read(batch) {
        const sdk = await client();
        try {
          const job = await sdk.batches.get({ name: batch });
          const state = job.state ?? JobState.JOB_STATE_UNSPECIFIED;
          if (!ended.includes(state)) return null;
          const answers = job.dest?.inlinedResponses ?? [];
          if (answers.length === 0) {
            throw new ProviderError('overloaded', job.error?.message ?? `The batch ended as ${state}`);
          }
          return new Map(
            answers.map((answer, index): [string, BatchOutcome] => [
              answer.metadata?.key ?? String(index),
              batchOutcome(answer, job.model?.replace(/^models\//, '') ?? ''),
            ]),
          );
        } catch (error) {
          throw failureOf(error, undefined, undefined, null);
        }
      },
      async cancel(batch) {
        const sdk = await client();
        try {
          await sdk.batches.cancel({ name: batch });
        } catch (error) {
          throw failureOf(error, undefined, undefined, null);
        }
      },
    },
  };
  return provider;
}

const ended: readonly JobState[] = [
  JobState.JOB_STATE_SUCCEEDED,
  JobState.JOB_STATE_PARTIALLY_SUCCEEDED,
  JobState.JOB_STATE_FAILED,
  JobState.JOB_STATE_CANCELLED,
  JobState.JOB_STATE_EXPIRED,
];

/** An answer without its count is counted by its length, so that no call is written down as free. */
const estimateTokens = (texts: readonly string[]) =>
  texts.reduce((sum, text) => sum + Math.ceil(text.length / 4), 0);

function assistantParts(parts: readonly AssistantPart[], model: string): Part[] {
  const made: Part[] = [];
  for (const part of parts) {
    if (part.type === 'text') {
      if (part.text !== '') made.push({ text: part.text });
    } else if (part.type === 'tool_call') {
      made.push({
        functionCall: { id: part.id, name: part.name, args: part.input as Record<string, unknown> },
      });
    } else if (part.provider === id && part.model === model) {
      const { signature, on } = part.data as Signature;
      const last = made.at(-1);
      if (on === 'previous' && last !== undefined) last.thoughtSignature = signature;
      else made.push({ text: '', thoughtSignature: signature });
    }
  }
  const call = made.find((part) => part.functionCall !== undefined);
  if (call !== undefined && call.thoughtSignature === undefined) call.thoughtSignature = signatureOfAnother;
  return made;
}

const keptKeys: ReadonlySet<string> = new Set([
  '$defs',
  '$ref',
  'type',
  'format',
  'title',
  'description',
  'enum',
  'items',
  'prefixItems',
  'minItems',
  'maxItems',
  'minimum',
  'maximum',
  'anyOf',
  'oneOf',
  'properties',
  'additionalProperties',
  'required',
]);
const formats: readonly unknown[] = ['date-time', 'date', 'time'];

/** The part of JSON Schema that the provider reads. Null for a shape that needs more than that. */
function schemaFor(schema: JsonSchema): JsonSchema | null {
  if (isRecursive(schema)) return null;
  let properties = 0;
  let optional = 0;
  let unions = 0;
  for (const node of nodesOf(schema)) {
    if ('allOf' in node || 'not' in node) return null;
    if (Array.isArray(node.anyOf) || Array.isArray(node.oneOf) || Array.isArray(node.type)) unions += 1;
    if (node.type === 'object' && node.properties !== undefined) {
      const keys = Object.keys(node.properties as object).length;
      const required = Array.isArray(node.required) ? node.required.length : 0;
      properties += keys;
      optional += keys - required;
    }
  }
  if (properties > mostProperties || optional > mostOptional || unions > mostUnions) return null;
  return reduced(schema);
}

function reduced(schema: JsonSchema): JsonSchema {
  const out: JsonSchema = {};
  const dropped: string[] = [];
  const each = (group: unknown) =>
    Object.fromEntries(
      Object.entries(group as Record<string, unknown>).map(([key, child]) => [key, reduceChild(child)]),
    );
  const reduceChild = (child: unknown): unknown =>
    typeof child === 'object' && child !== null && !Array.isArray(child)
      ? reduced(child as JsonSchema)
      : child;
  for (const [key, value] of Object.entries(schema)) {
    if (key === 'const') {
      out.enum = [value];
    } else if (!keptKeys.has(key) || (key === 'format' && !formats.includes(value))) {
      if (key !== 'default' && key !== '$schema' && key !== '$id')
        dropped.push(`${key}: ${JSON.stringify(value)}`);
    } else if (key === 'properties' || key === '$defs') {
      out[key] = each(value);
    } else if (key === 'items' || key === 'additionalProperties') {
      out[key] = reduceChild(value);
    } else if (key === 'anyOf' || key === 'oneOf' || key === 'prefixItems') {
      out[key] = (value as unknown[]).map(reduceChild);
    } else {
      out[key] = value;
    }
  }
  // zod writes the bounds of a whole number as the largest one there is, which says nothing.
  if (Math.abs(Number(out.minimum)) >= Number.MAX_SAFE_INTEGER) delete out.minimum;
  if (Math.abs(Number(out.maximum)) >= Number.MAX_SAFE_INTEGER) delete out.maximum;
  if (dropped.length > 0) {
    // A limit that the provider cannot hold the model to is still told to it.
    out.description = [out.description, `{${dropped.join(', ')}}`].filter(Boolean).join('\n\n');
  }
  return out;
}

const refusals: readonly string[] = [
  FinishReason.SAFETY,
  FinishReason.RECITATION,
  FinishReason.BLOCKLIST,
  FinishReason.PROHIBITED_CONTENT,
  FinishReason.SPII,
];

function createAnswer(model: string, onPart: ((part: StreamPart) => void) | undefined) {
  const parts: AssistantPart[] = [];
  let usage: Usage | undefined;
  let requestId: string | null = null;
  let finish: string | undefined;
  let blocked = false;
  /** A text that carries a signature must come back as it was, so nothing is added to it. */
  let open: { type: 'text'; text: string } | undefined;
  const sign = (signature: string, on: Signature['on']) => {
    parts.push({ type: 'private', provider: id, model, data: { signature, on } satisfies Signature });
    open = undefined;
  };

  return {
    usage: () => usage,
    requestId: () => requestId,
    add(chunk: GenerateContentResponse): void {
      requestId = chunk.responseId ?? requestId;
      if (chunk.usageMetadata !== undefined) {
        const said = chunk.usageMetadata;
        const cacheRead = said.cachedContentTokenCount ?? 0;
        usage = {
          input: Math.max(0, (said.promptTokenCount ?? 0) - cacheRead) + (said.toolUsePromptTokenCount ?? 0),
          output: said.candidatesTokenCount ?? 0,
          cacheRead,
          cacheWrite: 0,
          reasoning: said.thoughtsTokenCount ?? 0,
        };
      }
      if (chunk.promptFeedback?.blockReason !== undefined) blocked = true;
      const candidate = chunk.candidates?.[0];
      finish = candidate?.finishReason ?? finish;
      for (const part of candidate?.content?.parts ?? []) {
        if (part.thought === true) continue;
        if (part.functionCall !== undefined) {
          const call = {
            type: 'tool_call' as const,
            id: part.functionCall.id ?? `call_${requestId ?? 'none'}_${parts.length}`,
            name: part.functionCall.name ?? '',
            input: part.functionCall.args ?? {},
          };
          parts.push(call);
          open = undefined;
          onPart?.({ type: 'tool_call', call });
          if (part.thoughtSignature !== undefined) sign(part.thoughtSignature, 'previous');
          continue;
        }
        const text = part.text ?? '';
        if (text !== '') {
          if (open === undefined || part.thoughtSignature !== undefined) {
            open = { type: 'text', text };
            parts.push(open);
          } else {
            open.text += text;
          }
          onPart?.({ type: 'text', text });
        }
        if (part.thoughtSignature !== undefined)
          sign(part.thoughtSignature, text === '' ? 'none' : 'previous');
      }
    },
    result(ms: number): GenerateResult {
      const said = { usage, requestId };
      const spent = usage ?? noUsage;
      if (blocked || (finish !== undefined && refusals.includes(finish))) {
        return { parts, stop: 'refused', usage: spent, requestId, ms };
      }
      if (finish === undefined) {
        throw new ProviderError('overloaded', 'The answer broke off before its end', said);
      }
      if (finish.startsWith('MALFORMED')) {
        throw new ProviderError('invalid_output', `The provider could not read the answer: ${finish}`, said);
      }
      if (finish !== FinishReason.STOP && finish !== FinishReason.MAX_TOKENS) {
        throw new ProviderError('invalid_output', `The answer ended as ${finish}`, said);
      }
      const calls = parts.some((part) => part.type === 'tool_call');
      const stop: StopReason = finish === FinishReason.MAX_TOKENS ? 'length' : calls ? 'tool_calls' : 'end';
      return { parts, stop, usage: spent, requestId, ms };
    },
  };
}

function batchOutcome(
  answer: { response?: GenerateContentResponse; error?: { code?: number; message?: string } },
  model: string,
): BatchOutcome {
  if (answer.response === undefined) {
    const status = httpStatusOf[answer.error?.code ?? 0] ?? 500;
    return {
      ok: false,
      kind: kindOfStatus(status),
      detail: answer.error?.message ?? 'The batch holds no answer',
      usage: noUsage,
    };
  }
  const made = createAnswer(model, undefined);
  try {
    made.add(answer.response);
    return { ok: true, result: made.result(0) };
  } catch (error) {
    const failure = error as ProviderError;
    return { ok: false, kind: failure.kind, detail: failure.message, usage: failure.usage ?? noUsage };
  }
}

/** The codes of google.rpc that an item of a batch fails with. */
const httpStatusOf: Partial<Record<number, number>> = {
  1: 499,
  3: 400,
  4: 504,
  5: 404,
  7: 403,
  8: 429,
  13: 500,
  14: 503,
  16: 401,
};

function kindOfStatus(status: number): ProviderErrorKind {
  if (status === 401 || status === 403) return 'auth';
  if (status === 408 || status === 504) return 'timeout';
  if (status === 413) return 'too_long';
  if (status === 429) return 'rate_limited';
  if (status === 499) return 'cancelled';
  return status >= 500 ? 'overloaded' : 'bad_request';
}

interface GoogleError {
  error?: {
    message?: string;
    status?: string;
    details?: { '@type'?: string; reason?: string; retryDelay?: string }[];
  };
}

function failureOf(
  error: unknown,
  signal: AbortSignal | undefined,
  usage: Usage | undefined,
  requestId: string | null,
): ProviderError {
  if (error instanceof ProviderError) return error;
  const said = { usage, requestId };
  if (signal?.aborted) return new ProviderError('cancelled', 'The call was cancelled', said);
  if (error instanceof ApiError) {
    const { message = error.message, details = [] } = bodyOf(error.message).error ?? {};
    if (details.some((detail) => detail.reason === 'API_KEY_INVALID')) {
      return new ProviderError('auth', message, said);
    }
    // The provider has no code for this, only its words.
    if (error.status === 400 && /token count.*exceeds|exceeds the maximum number of tokens/i.test(message)) {
      return new ProviderError('too_long', message, said);
    }
    const delay = details.find((detail) => detail.retryDelay !== undefined)?.retryDelay;
    const retryAfterMs = delay === undefined ? undefined : Math.ceil(Number.parseFloat(delay) * 1000);
    return new ProviderError(kindOfStatus(error.status), message, { ...said, retryAfterMs });
  }
  const { name, message } = error as Error;
  if (name === 'AbortError' || name === 'TimeoutError') {
    return new ProviderError('timeout', 'The provider did not answer in time', said);
  }
  return new ProviderError('overloaded', `The provider could not be reached: ${message}`, said);
}

/** The SDK gives the body of an error as its message, inside a stream with some words before it. */
function bodyOf(message: string): GoogleError {
  try {
    return JSON.parse(message.slice(Math.max(0, message.indexOf('{')))) as GoogleError;
  } catch {
    return {};
  }
}
