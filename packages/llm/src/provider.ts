/**
 * The one interface every model provider is reached through. Chapter 22 section 16.1.
 *
 * An adapter turns a neutral request into its provider's own, and the answer back. It chooses no model,
 * retries nothing, checks no budget and validates no answer: the layer does those for every provider alike.
 */

export const efforts = ['low', 'medium', 'high'] as const;
export type Effort = (typeof efforts)[number];

export interface ModelCapabilities {
  tools: boolean;
  strictTools: boolean;
  structuredOutput: boolean;
  images: boolean;
  promptCache: boolean;
  contextTokens: number;
  maxOutputTokens: number;
  /** Empty for a model that takes no such setting. */
  effortLevels: readonly Effort[];
  embeddings: boolean;
  batch: boolean;
}

export interface ModelInfo {
  /** The provider's own id of the model. */
  id: string;
  tier: 'most_capable' | 'balanced' | 'fast' | 'embedding';
  capabilities: ModelCapabilities;
}

export type JsonSchema = Record<string, unknown>;

export interface SystemBlock {
  readonly text: string;
  /** The end of a beginning that stays the same from call to call. */
  readonly cache?: boolean;
}

export interface TextPart {
  type: 'text';
  text: string;
}
export interface ImagePart {
  type: 'image';
  /** The id of a row of `files`. */
  file: string;
}
export interface ToolCallPart {
  type: 'tool_call';
  id: string;
  name: string;
  input: unknown;
}
export interface ToolResultPart {
  type: 'tool_result';
  id: string;
  output: string;
  isError?: boolean;
}
/** A provider's own reasoning. Nobody reads it, and only the model that made it is sent it back. */
export interface PrivatePart {
  type: 'private';
  provider: string;
  model: string;
  data: unknown;
}

export type UserPart = TextPart | ImagePart;
export type AssistantPart = TextPart | ToolCallPart | PrivatePart;

export type Message =
  | { role: 'user'; parts: readonly UserPart[] }
  | { role: 'assistant'; parts: readonly AssistantPart[] }
  | { role: 'tool'; parts: readonly ToolResultPart[] };

export interface ToolDefinition {
  readonly name: string;
  readonly description: string;
  readonly schema: JsonSchema;
  readonly strict?: boolean;
}

export interface Trace {
  /** Whose files the request may read. Null for the platform's own work. */
  organization: string | null;
  run: string | null;
  step: string | null;
  task: string;
}

export type StreamPart =
  | { type: 'text'; text: string }
  /** A whole tool call. Its input has not been validated yet, so it is shown and never run from here. */
  | { type: 'tool_call'; call: ToolCallPart };

export interface GenerateRequest {
  model: string;
  /** Of the model, from the platform's own table. Without it the adapter goes by its own list. */
  capabilities?: ModelCapabilities | undefined;
  system: readonly SystemBlock[];
  messages: readonly Message[];
  tools?: readonly ToolDefinition[] | undefined;
  /** The shape the answer must have. */
  output?: JsonSchema | undefined;
  effort?: Effort | undefined;
  maxOutputTokens?: number | undefined;
  /** Gets each part as it arrives. The result still holds the whole answer. */
  stream?: ((part: StreamPart) => void) | undefined;
  deadlineMs: number;
  signal?: AbortSignal | undefined;
  trace: Trace;
}

/** No token is counted twice: `input` is what no cache held, and `output` has no reasoning in it. */
export interface Usage {
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
  reasoning: number;
}

export const noUsage: Usage = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, reasoning: 0 };

export type StopReason = 'end' | 'tool_calls' | 'length' | 'refused';

export interface GenerateResult {
  parts: AssistantPart[];
  stop: StopReason;
  usage: Usage;
  requestId: string | null;
  ms: number;
}

export interface EmbedRequest {
  model: string;
  texts: readonly string[];
  dimensions: number;
  signal?: AbortSignal | undefined;
  deadlineMs: number;
}
export interface EmbedResult {
  /** One for each text, in the same order. */
  vectors: number[][];
  usage: Usage;
  requestId: string | null;
  ms: number;
}

export interface CheckResult {
  ok: boolean;
  /** Never holds the key. */
  detail: string;
  ms: number;
}

export interface BatchItem {
  /** Letters, digits, `_` and `-`, at most 64. */
  id: string;
  request: GenerateRequest;
}
export type BatchOutcome =
  { ok: true; result: GenerateResult } | { ok: false; kind: ProviderErrorKind; detail: string; usage: Usage };

export interface ModelProvider {
  /** The key of a row of `ai_providers`. */
  readonly id: string;
  models(): readonly ModelInfo[];
  generate(request: GenerateRequest): Promise<GenerateResult>;
  embed?(request: EmbedRequest): Promise<EmbedResult>;
  count(request: GenerateRequest): Promise<{ inputTokens: number }>;
  check(): Promise<CheckResult>;
  /** Work nobody waits for, at a lower price. All items name one model. */
  batch?: {
    submit(items: readonly BatchItem[]): Promise<string>;
    /** Null while it is still being worked on. */
    read(batch: string): Promise<ReadonlyMap<string, BatchOutcome> | null>;
    cancel(batch: string): Promise<void>;
  };
}

/** The words of `model_calls.outcome` but `ok`. */
export const providerErrorKinds = [
  'rate_limited',
  'overloaded',
  'refused',
  'too_long',
  'bad_request',
  'auth',
  'timeout',
  'invalid_output',
  'cancelled',
] as const;
export type ProviderErrorKind = (typeof providerErrorKinds)[number];

export interface ProviderErrorDetail {
  /** How long the provider asked to wait. */
  retryAfterMs?: number | undefined;
  /** What was used before it failed, where the provider said. */
  usage?: Usage | undefined;
  requestId?: string | null | undefined;
}

export class ProviderError extends Error {
  readonly kind: ProviderErrorKind;
  readonly retryAfterMs: number | undefined;
  readonly usage: Usage | undefined;
  readonly requestId: string | null;

  constructor(kind: ProviderErrorKind, message: string, detail: ProviderErrorDetail = {}) {
    super(message);
    this.name = 'ProviderError';
    this.kind = kind;
    this.retryAfterMs = detail.retryAfterMs;
    this.usage = detail.usage;
    this.requestId = detail.requestId ?? null;
  }
}

/**
 * The error as this package knows it, or null for one that is no provider's. A provider built elsewhere,
 * such as the fake of the tests, throws one of its own with the same name and fields.
 */
export function providerErrorOf(error: unknown): ProviderError | null {
  if (error instanceof ProviderError) return error;
  if (!(error instanceof Error) || error.name !== 'ProviderError' || !('kind' in error)) return null;
  const kind = providerErrorKinds.find((one) => one === error.kind);
  return kind === undefined ? null : new ProviderError(kind, error.message, error as ProviderErrorDetail);
}

/** Reads a provider's key through the platform's vault. Null where none is set. */
export interface ProviderKeys {
  read(provider: string): Promise<string | null>;
}

/** Reads an image by the id of its row of `files`, inside the organization that owns it. */
export interface ImageReader {
  read(file: string, organization: string | null): Promise<{ contentType: string; bytes: Uint8Array }>;
}

export interface AdapterDeps {
  keys: ProviderKeys;
  images: ImageReader;
  clock: { now(): Date };
  /** Every request goes out through this. */
  fetch: typeof globalThis.fetch;
}
