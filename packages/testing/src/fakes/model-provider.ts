/**
 * A model provider that answers by a script, through the interface of chapter 22 section 16.1. It stands
 * for either provider: a test makes one for each.
 *
 *   const anthropic = createFakeModelProvider({ id: 'anthropic', clock });
 *   anthropic.script('sorter.classify', { output: { kind: 'interested' } });
 *   anthropic.fail('sorter.classify', 'overloaded', { times: 2 });
 *   ...
 *   expect(anthropic.asked('sorter.classify')).toHaveLength(3);
 *
 * The shapes below are those of @superseo/llm, which stands on this package for its own tests and so cannot
 * be imported here. A test of @superseo/llm holds the two together.
 */
import { createHash } from 'node:crypto';
import type { Clock } from '@superseo/api-contract/primitives';

type Effort = 'low' | 'medium' | 'high';
type FakeErrorKind =
  | 'rate_limited'
  | 'overloaded'
  | 'refused'
  | 'too_long'
  | 'bad_request'
  | 'auth'
  | 'timeout'
  | 'invalid_output'
  | 'cancelled';

export interface FakeCapabilities {
  tools: boolean;
  strictTools: boolean;
  structuredOutput: boolean;
  images: boolean;
  promptCache: boolean;
  contextTokens: number;
  maxOutputTokens: number;
  effortLevels: readonly Effort[];
  embeddings: boolean;
  batch: boolean;
}
export interface FakeModel {
  id: string;
  tier: 'most_capable' | 'balanced' | 'fast' | 'embedding';
  capabilities: FakeCapabilities;
}

interface TextPart {
  type: 'text';
  text: string;
}
interface ToolCallPart {
  type: 'tool_call';
  id: string;
  name: string;
  input: unknown;
}
interface PrivatePart {
  type: 'private';
  provider: string;
  model: string;
  data: unknown;
}
type AssistantPart = TextPart | ToolCallPart | PrivatePart;
type Message =
  | { role: 'user'; parts: readonly (TextPart | { type: 'image'; file: string })[] }
  | { role: 'assistant'; parts: readonly AssistantPart[] }
  | {
      role: 'tool';
      parts: readonly { type: 'tool_result'; id: string; output: string; isError?: boolean }[];
    };

export interface FakeUsage {
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
  reasoning: number;
}

export interface FakeGenerateRequest {
  model: string;
  capabilities?: FakeCapabilities | undefined;
  system: readonly { readonly text: string; readonly cache?: boolean }[];
  messages: readonly Message[];
  tools?:
    | readonly { name: string; description: string; schema: Record<string, unknown>; strict?: boolean }[]
    | undefined;
  output?: Record<string, unknown> | undefined;
  effort?: Effort | undefined;
  maxOutputTokens?: number | undefined;
  stream?:
    | ((part: { type: 'text'; text: string } | { type: 'tool_call'; call: ToolCallPart }) => void)
    | undefined;
  deadlineMs: number;
  signal?: AbortSignal | undefined;
  trace: { organization: string | null; run: string | null; step: string | null; task: string };
}
export interface FakeGenerateResult {
  parts: AssistantPart[];
  stop: 'end' | 'tool_calls' | 'length' | 'refused';
  usage: FakeUsage;
  requestId: string | null;
  ms: number;
}

/** One scripted answer. What is left out is made up: usage by length, the reason to stop by the parts. */
export interface FakeAnswer {
  text?: string;
  /** Written as the JSON of the answer, for a call that asked for a shape. */
  output?: unknown;
  toolCalls?: readonly { id?: string; name: string; input: unknown }[];
  /** Reasoning that only the model that answers may be sent again. */
  reasoning?: unknown;
  stop?: FakeGenerateResult['stop'];
  usage?: Partial<FakeUsage>;
  /** How long the answer takes on the test's clock. */
  takesMs?: number;
}
export type FakeScript = FakeAnswer | ((request: FakeGenerateRequest) => FakeAnswer);

export interface FakeFailure {
  /** How many calls fail before the script goes on. 1 when left out. `Infinity` for all of them. */
  times?: number;
  message?: string;
  retryAfterMs?: number;
  /** What the provider charges for although it failed. */
  usage?: Partial<FakeUsage>;
}

export interface FakeModelProvider {
  readonly id: string;
  models(): readonly FakeModel[];
  generate(request: FakeGenerateRequest): Promise<FakeGenerateResult>;
  embed(request: {
    model: string;
    texts: readonly string[];
    dimensions: number;
    signal?: AbortSignal | undefined;
    deadlineMs: number;
  }): Promise<{ vectors: number[][]; usage: FakeUsage; requestId: string | null; ms: number }>;
  count(request: FakeGenerateRequest): Promise<{ inputTokens: number }>;
  check(): Promise<{ ok: boolean; detail: string; ms: number }>;
  readonly batch: {
    submit(items: readonly { id: string; request: FakeGenerateRequest }[]): Promise<string>;
    read(
      batch: string,
    ): Promise<ReadonlyMap<
      string,
      | { ok: true; result: FakeGenerateResult }
      | { ok: false; kind: FakeErrorKind; detail: string; usage: FakeUsage }
    > | null>;
    cancel(batch: string): Promise<void>;
  };

  /**
   * The answers of a task. Each is given once, in order, and the last one again and again. A second call
   * for the same task takes the place of the first.
   */
  script(task: string, ...answers: [FakeScript, ...FakeScript[]]): void;
  /** The next calls of a task fail. Those already asked to fail go first. */
  fail(task: string, kind: FakeErrorKind, how?: FakeFailure): void;
  /** Whether the key is accepted. With a bad one every call fails with `auth`, and `check` says so. */
  setKeyAccepted(accepted: boolean): void;
  /**
   * How long a batch is worked on, on the test's clock. 0 when nothing is said. Of one that is cancelled
   * before, the first `done` calls were answered and are charged for. A provider that cannot be asked how a
   * batch stands is `fail('batch.read', 'overloaded')`.
   */
  setBatchTakes(ms: number, done?: number): void;
  /** Every request that arrived, also those that failed, the first one first. */
  readonly requests: readonly FakeGenerateRequest[];
  /** The requests of one task. */
  asked(task: string): FakeGenerateRequest[];
  /** The texts of every embedding request. */
  readonly embedded: readonly (readonly string[])[];
  readonly batches: readonly { id: string; items: number; cancelled: boolean }[];
  /** Forgets the scripts, the failures and the requests. */
  reset(): void;
}

const capabilities: FakeCapabilities = {
  tools: true,
  strictTools: true,
  structuredOutput: true,
  images: true,
  promptCache: true,
  contextTokens: 1_000_000,
  maxOutputTokens: 64_000,
  effortLevels: ['low', 'medium', 'high'],
  embeddings: false,
  batch: true,
};
const none: FakeUsage = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, reasoning: 0 };
const tokens = (text: string) => Math.ceil(text.length / 4);

/** The model layer knows a provider's error by its name and its kind. */
const errors = (
  kind: FakeErrorKind,
  message: string,
  detail: { retryAfterMs?: number | undefined; usage?: FakeUsage | undefined; requestId: string },
) => Object.assign(new Error(message), { name: 'ProviderError', kind, ...detail });

export function createFakeModelProvider(options: {
  id: string;
  clock: Clock;
  models?: readonly FakeModel[];
}): FakeModelProvider {
  const { id, clock } = options;
  const models = options.models ?? [
    { id: `${id}-most-capable`, tier: 'most_capable', capabilities },
    { id: `${id}-balanced`, tier: 'balanced', capabilities },
    { id: `${id}-fast`, tier: 'fast', capabilities },
    {
      id: `${id}-embedding`,
      tier: 'embedding',
      capabilities: {
        ...capabilities,
        tools: false,
        structuredOutput: false,
        images: false,
        embeddings: true,
      },
    },
  ];
  const scripts = new Map<string, FakeScript[]>();
  const failures = new Map<string, { kind: FakeErrorKind; how: FakeFailure; left: number }[]>();
  const requests: FakeGenerateRequest[] = [];
  const embedded: (readonly string[])[] = [];
  const batches: {
    id: string;
    items: number;
    cancelled: boolean;
    at: number;
    run: (most?: number) => Outcomes;
  }[] = [];
  let accepted = true;
  let batchTakes = 0;
  let doneWhenCancelled = 0;
  let served = 0;

  type Outcomes = Map<
    string,
    | { ok: true; result: FakeGenerateResult }
    | { ok: false; kind: FakeErrorKind; detail: string; usage: FakeUsage }
  >;

  const nextId = () => {
    served += 1;
    return `${id}-request-${served}`;
  };

  function failureOf(task: string): ReturnType<typeof errors> | null {
    if (!accepted) {
      return errors('auth', 'The provider rejected the key', { requestId: nextId() });
    }
    const waiting = failures.get(task)?.find((one) => one.left > 0);
    if (waiting === undefined) return null;
    waiting.left -= 1;
    const { message = `The fake provider fails as ${waiting.kind}`, retryAfterMs, usage } = waiting.how;
    return errors(waiting.kind, message, {
      retryAfterMs,
      usage: usage === undefined ? undefined : { ...none, ...usage },
      requestId: nextId(),
    });
  }

  function sizeOf(request: FakeGenerateRequest): number {
    const { system, messages, tools = [], output = {} } = request;
    return tokens([...system.map((block) => block.text), JSON.stringify([messages, tools, output])].join(''));
  }

  function answerOf(request: FakeGenerateRequest): { result: FakeGenerateResult; takesMs: number } {
    const { task } = request.trace;
    const answers = scripts.get(task);
    const script = answers !== undefined && answers.length > 1 ? answers.shift() : answers?.[0];
    if (script === undefined) throw new Error(`No answer is scripted for ${task}`);
    const answer = typeof script === 'function' ? script(request) : script;
    const parts: AssistantPart[] = [];
    if (answer.reasoning !== undefined) {
      parts.push({ type: 'private', provider: id, model: request.model, data: answer.reasoning });
    }
    const text = answer.output === undefined ? answer.text : JSON.stringify(answer.output);
    if (text !== undefined) parts.push({ type: 'text', text });
    const calls = (answer.toolCalls ?? []).map((call, index) => ({
      type: 'tool_call' as const,
      id: call.id ?? `call_${served + 1}_${index + 1}`,
      name: call.name,
      input: call.input,
    }));
    parts.push(...calls);
    return {
      result: {
        parts,
        stop: answer.stop ?? (calls.length > 0 ? 'tool_calls' : 'end'),
        usage: {
          ...none,
          input: sizeOf(request),
          output: tokens((text ?? '') + (calls.length > 0 ? JSON.stringify(calls) : '')),
          ...answer.usage,
        },
        requestId: nextId(),
        ms: answer.takesMs ?? 0,
      },
      takesMs: answer.takesMs ?? 0,
    };
  }

  /** Stops with the signal, as a real call does, and says what was used until then. */
  async function take(ms: number, signal: AbortSignal | undefined, usage: FakeUsage): Promise<void> {
    try {
      if (signal?.aborted) throw signal.reason;
      if (ms > 0) await clock.wait(ms, signal);
    } catch {
      throw errors('cancelled', 'The call was cancelled', { usage, requestId: `${id}-cancelled` });
    }
  }

  return {
    id,
    models: () => models,
    requests,
    embedded,
    batches,

    async generate(request) {
      requests.push(request);
      const failure = failureOf(request.trace.task);
      if (failure !== null) throw failure;
      const { result, takesMs } = answerOf(request);
      await take(takesMs, request.signal, { ...result.usage, output: 0, reasoning: 0 });
      for (const part of result.parts) {
        if (part.type === 'tool_call') request.stream?.({ type: 'tool_call', call: part });
        else if (part.type === 'text') {
          for (const word of part.text.match(/\S+\s*|\s+/g) ?? [])
            request.stream?.({ type: 'text', text: word });
        }
      }
      return result;
    },

    async embed(request) {
      embedded.push(request.texts);
      const failure = failureOf('embed.text');
      if (failure !== null) throw failure;
      await take(0, request.signal, none);
      const input = request.texts.reduce((sum, text) => sum + tokens(text), 0);
      return {
        vectors: request.texts.map((text) => vectorOf(text, request.dimensions)),
        usage: { ...none, input },
        requestId: nextId(),
        ms: 0,
      };
    },

    count: async (request) => ({ inputTokens: sizeOf(request) }),

    check: async () =>
      accepted
        ? { ok: true, detail: 'The key is accepted', ms: 0 }
        : { ok: false, detail: 'The provider rejected the key', ms: 0 },

    batch: {
      async submit(items) {
        const refused = accepted ? null : failureOf('');
        if (refused !== null) throw refused;
        const run = (most = items.length): Outcomes => {
          const outcomes: Outcomes = new Map();
          for (const { id: item } of items.slice(most)) {
            outcomes.set(item, {
              ok: false,
              kind: 'cancelled',
              detail: 'The batch was cancelled',
              usage: none,
            });
          }
          for (const { id: item, request } of items.slice(0, most)) {
            requests.push(request);
            const failure = failureOf(request.trace.task);
            if (failure === null) outcomes.set(item, { ok: true, result: answerOf(request).result });
            else {
              const { kind, message, usage = none } = failure;
              outcomes.set(item, { ok: false, kind, detail: message, usage });
            }
          }
          return outcomes;
        };
        const name = `${id}-batch-${batches.length + 1}`;
        batches.push({ id: name, items: items.length, cancelled: false, at: clock.now().getTime(), run });
        return name;
      },
      async read(name) {
        const batch = batches.find((one) => one.id === name);
        if (batch === undefined) throw errors('bad_request', `No batch ${name}`, { requestId: nextId() });
        const failure = failureOf('batch.read');
        if (failure !== null) throw failure;
        if (batch.cancelled) return batch.run(doneWhenCancelled);
        return clock.now().getTime() - batch.at < batchTakes ? null : batch.run();
      },
      async cancel(name) {
        const batch = batches.find((one) => one.id === name);
        if (batch !== undefined) batch.cancelled = true;
      },
    },

    script(task, ...answers) {
      scripts.set(task, answers);
    },
    fail(task, kind, how = {}) {
      failures.set(task, [...(failures.get(task) ?? []), { kind, how, left: how.times ?? 1 }]);
    },
    setKeyAccepted(value) {
      accepted = value;
    },
    setBatchTakes(ms, done = 0) {
      batchTakes = ms;
      doneWhenCancelled = done;
    },
    asked: (task) => requests.filter((request) => request.trace.task === task),
    reset() {
      scripts.clear();
      failures.clear();
      requests.length = 0;
      embedded.length = 0;
      batches.length = 0;
      accepted = true;
      batchTakes = 0;
    },
  };
}

/** The same text always gives the same vector of length one, and texts that share words lie closer. */
function vectorOf(text: string, dimensions: number): number[] {
  const vector = Array.from({ length: dimensions }, () => 0);
  for (const word of text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? ['']) {
    const at = createHash('sha256').update(word).digest().readUInt32BE(0) % dimensions;
    vector[at] = (vector[at] ?? 0) + 1;
  }
  const length = Math.hypot(...vector) || 1;
  return vector.map((value) => value / length);
}
