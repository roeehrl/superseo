/**
 * Zero-dependency W3C Trace Context and OTLP/HTTP JSON (`/v1/traces`) batching tracer.
 * Chapter 25 sections 10 and 14.
 *
 * Uses only Web/Node 22 globals (`fetch`, `crypto.getRandomValues`, `AbortSignal.timeout`, `setInterval`)
 * so `@superseo/api-contract/primitives` remains free of `node:*` imports and external dependencies.
 */
import { z } from 'zod';
import { type Clock, systemClock } from './clock.ts';

export const OTEL_SCHEMA_URL = 'https://opentelemetry.io/schemas/1.37.0';

export const OTEL_ALLOWED_ATTRIBUTES: ReadonlySet<string> = new Set([
  'http.request.method',
  'http.route',
  'http.response.status_code',
  'superseo.request_id',
  'superseo.org_id',
  'superseo.caller_kind',
  'superseo.operation',
  'superseo.effect',
  'superseo.outcome',
  'superseo.job_kind',
  'superseo.job_attempt',
  'db.duration_ms',
  'provider.duration_ms',
  'model.duration_ms',
  'gen_ai.operation.name',
  'gen_ai.agent.name',
  'gen_ai.agent.id',
  'gen_ai.provider.name',
  'gen_ai.usage.input_tokens',
  'gen_ai.usage.output_tokens',
  'gen_ai.tool.name',
]);

export type SpanAttributeValue = string | number | boolean | null | undefined;
export type SpanAttributes = Readonly<Record<string, SpanAttributeValue>>;

/** OpenTelemetry `SpanKind` numeric values for OTLP/JSON. */
export const SPAN_KIND_INTERNAL = 1;
export const SPAN_KIND_SERVER = 2;
export const SPAN_KIND_CLIENT = 3;
export const SPAN_KIND_PRODUCER = 4;
export const SPAN_KIND_CONSUMER = 5;
export type SpanKind =
  | typeof SPAN_KIND_INTERNAL
  | typeof SPAN_KIND_SERVER
  | typeof SPAN_KIND_CLIENT
  | typeof SPAN_KIND_PRODUCER
  | typeof SPAN_KIND_CONSUMER;

/** OpenTelemetry `StatusCode` numeric values for OTLP/JSON. */
export const SPAN_STATUS_UNSET = 0;
export const SPAN_STATUS_OK = 1;
export const SPAN_STATUS_ERROR = 2;
export type SpanStatusCode = typeof SPAN_STATUS_UNSET | typeof SPAN_STATUS_OK | typeof SPAN_STATUS_ERROR;

export interface TraceContext {
  readonly version: string;
  readonly traceId: string;
  readonly spanId: string;
  readonly traceFlags: string;
}

export interface StartSpanOptions {
  readonly kind?: SpanKind;
  readonly parent?: TraceContext | string | null;
  readonly attributes?: SpanAttributes;
}

export interface OtelSpan {
  readonly context: TraceContext | null;
  /** Valid W3C `traceparent` for this span, or null when tracing is disabled. */
  readonly traceparent: string | null;
  setAttribute(key: string, value: SpanAttributeValue): void;
  setAttributes(attributes: SpanAttributes): void;
  updateName(name: string): void;
  setStatus(code: SpanStatusCode, message?: string): void;
  end(): void;
}

export interface OtelExportError {
  readonly message: string;
  readonly status?: number;
}

export interface OtelTracerOptions {
  readonly endpoint?: string | undefined;
  readonly serviceName: string;
  readonly serviceVersion: string;
  readonly clock?: Pick<Clock, 'now'>;
  readonly fetchImpl?: typeof fetch;
  readonly maxQueueSize?: number;
  readonly maxBatchSize?: number;
  readonly flushIntervalMs?: number;
  readonly exportTimeoutMs?: number;
  readonly scopeName?: string;
  readonly onError?: (error: OtelExportError) => void;
}

export interface OtelTracer {
  readonly enabled: boolean;
  readonly serviceName: string;
  readonly serviceVersion: string;
  readonly droppedCount: number;
  readonly queuedCount: number;
  startSpan(name: string, options?: StartSpanOptions): OtelSpan;
  flush(): Promise<void>;
  close(): Promise<void>;
}

const DEFAULT_MAX_QUEUE_SIZE = 2048;
const DEFAULT_MAX_BATCH_SIZE = 128;
const DEFAULT_FLUSH_INTERVAL_MS = 2000;
const DEFAULT_EXPORT_TIMEOUT_MS = 3000;
const DEFAULT_SCOPE_NAME = 'superseo.platform';
const MAX_STATUS_MESSAGE_LENGTH = 200;

const TRACEPARENT_PATTERN = /^([\da-f]{2})-([\da-f]{32})-([\da-f]{16})-([\da-f]{2})$/i;
const ALL_ZERO_TRACE_ID = '00000000000000000000000000000000';
const ALL_ZERO_SPAN_ID = '0000000000000000';

const REDACT_SHAPES: readonly RegExp[] = [
  /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/g,
  /\beyJ[\w-]{8,}\.[\w-]{8,}(?:\.[\w-]*)?/g,
  /\bsk-(?:ant-|proj-)?[\w-]{16,}/g,
  /\b(?:AIza[\w-]{30,}|AQ\.[\w.-]{30,})/g,
  /\bya29\.[\w.-]{16,}/g,
  /\b1\/\/0[\w-]{20,}/g,
  /\bGOCSPX-[\w-]{20,}/g,
  /\bgh[pousr]_\w{20,}/g,
  /\bgithub_pat_\w{20,}/g,
  /\bxox[a-z]-[\w-]{10,}/g,
  /\bxkeysib-[A-Za-z0-9._-]+/g,
  /\bxsmtpsib-[A-Za-z0-9._-]+/g,
  /\bAGE-SECRET-KEY-[A-Za-z0-9]+/gi,
  /\bA(?:KIA|SIA)[A-Z0-9]{16}\b/g,
  /\bwhsec_[\w+/=]{16,}/g,
  /\bnp_(?:live|test)_[\w-]+/g,
  /\bsseoadm?_(?:code|at|rt|pat|client)_[A-Za-z0-9_-]{20,}\b/g,
  /\bre_\w{20,}/g,
  /\bAQ[\w-]{100,}/g,
];

const REDACT_AUTH = /\b(Bearer|Basic|DPoP)\s+[\w.~+/=-]{6,}/gi;
const REDACT_URL = /\b[a-z][a-z0-9+.-]*:\/\/[^\s"'<>)]+/gi;
const REDACT_EMAIL = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g;
const REDACT_ASSIGNED =
  /\b((?:x[-_])?(?:authorization|cookie|password|passwd|secret|client[-_]?secret|webhook[-_]?secret|(?:access|refresh|id|bearer|session|csrf|auth|api)[-_]?token|token|(?:api|auth|private|signing|encryption)[-_]?key|key|credentials?|signature|totp|otp))(=|"\s*:\s*"|:\s+["']?)([^&\s"'<>#,}]+)/gi;

const hasControlChars = (value: string): boolean => {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code < 0x20 || code === 0x7f) return true;
  }
  return false;
};

/** Validates an optional OTLP/HTTP base URL: `http://` or `https://`, no userinfo, no query or fragment. */
export function isValidOtelEndpoint(value: string): boolean {
  if (!URL.canParse(value)) return false;
  const parsed = new URL(value);
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
  if (parsed.username !== '' || parsed.password !== '') return false;
  if (parsed.search !== '' || parsed.hash !== '') return false;
  return true;
}

const emptyAsUndefined = (value: unknown) =>
  typeof value === 'string' && value.trim() === '' ? undefined : value;

export const otelEndpointSchema = z.preprocess(
  emptyAsUndefined,
  z
    .string()
    .refine(isValidOtelEndpoint, {
      error: 'An http:// or https:// URL without userinfo, query, or fragment',
    })
    .optional(),
);

export const otelServiceNameSchema = z.preprocess(
  emptyAsUndefined,
  z
    .string()
    .min(1)
    .max(128)
    .refine((value) => !hasControlChars(value), {
      error: 'A service name without control characters',
    })
    .optional(),
);

export function resolveTracesUrl(endpoint: string): string {
  const trimmed = endpoint.trim().replace(/\/+$/, '');
  return trimmed.endsWith('/v1/traces') ? trimmed : `${trimmed}/v1/traces`;
}

/** Parses a W3C `traceparent` header into normalized lowercase fields, or null if invalid. */
export function parseTraceparent(value: unknown): TraceContext | null {
  if (typeof value !== 'string') return null;
  const match = TRACEPARENT_PATTERN.exec(value.trim());
  if (match === null) return null;
  const version = match[1]?.toLowerCase() ?? '';
  const traceId = match[2]?.toLowerCase() ?? '';
  const spanId = match[3]?.toLowerCase() ?? '';
  const traceFlags = match[4]?.toLowerCase() ?? '';
  if (version === 'ff' || traceId === ALL_ZERO_TRACE_ID || spanId === ALL_ZERO_SPAN_ID) return null;
  return { version, traceId, spanId, traceFlags };
}

export function formatTraceparent(context: TraceContext): string {
  return `${context.version}-${context.traceId}-${context.spanId}-${context.traceFlags}`;
}

function randomHex(byteCount: number, forbidden: string): string {
  const bytes = new Uint8Array(byteCount);
  for (;;) {
    globalThis.crypto.getRandomValues(bytes);
    let hex = '';
    for (const byte of bytes) hex += byte.toString(16).padStart(2, '0');
    if (hex !== forbidden) return hex;
  }
}

/** Strips secrets, tokens, emails, and URLs, collapses whitespace, and caps length at 200 chars. */
export function redactStatusMessage(message: string): string {
  let clean = message;
  for (const shape of REDACT_SHAPES) clean = clean.replace(shape, '[redacted]');
  clean = clean
    .replace(REDACT_URL, '[redacted-url]')
    .replace(REDACT_AUTH, '$1 [redacted]')
    .replace(REDACT_EMAIL, '[redacted-email]')
    .replace(REDACT_ASSIGNED, '$1$2[redacted]')
    .replace(/\s+/g, ' ')
    .trim();
  return clean.slice(0, MAX_STATUS_MESSAGE_LENGTH);
}

type OtlpValue =
  | { readonly stringValue: string }
  | { readonly intValue: string }
  | { readonly doubleValue: number }
  | { readonly boolValue: boolean };

interface OtlpAttribute {
  readonly key: string;
  readonly value: OtlpValue;
}

function encodeAttributeValue(key: string, value: SpanAttributeValue): OtlpValue | null {
  if (value === null || value === undefined) return null;
  if (typeof value === 'boolean') return { boolValue: value };
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) return null;
    if (Number.isInteger(value)) return { intValue: String(value) };
    return { doubleValue: Math.round(value * 1000) / 1000 };
  }
  if (value === '') return null;
  const sanitized =
    key === 'http.route' ? redactStatusMessage(value.split(/[?#]/, 1)[0] ?? '') : redactStatusMessage(value);
  return sanitized === '' ? null : { stringValue: sanitized };
}

function filterAllowedAttributes(attributes: SpanAttributes): OtlpAttribute[] {
  const result: OtlpAttribute[] = [];
  for (const [key, value] of Object.entries(attributes)) {
    if (!OTEL_ALLOWED_ATTRIBUTES.has(key)) continue;
    const encoded = encodeAttributeValue(key, value);
    if (encoded !== null) result.push({ key, value: encoded });
  }
  return result;
}

interface StoredSpan {
  readonly traceId: string;
  readonly spanId: string;
  readonly parentSpanId?: string;
  readonly name: string;
  readonly kind: SpanKind;
  readonly startTimeUnixNano: string;
  readonly endTimeUnixNano: string;
  readonly attributes: Record<string, SpanAttributeValue>;
  readonly status: { readonly code: SpanStatusCode; readonly message?: string };
}

class RingBuffer<T> {
  private readonly items: (T | undefined)[];
  private readonly capacity: number;
  private head = 0;
  private count = 0;
  private dropped = 0;

  constructor(capacity: number) {
    this.capacity = capacity;
    this.items = new Array<T | undefined>(capacity);
  }

  get size(): number {
    return this.count;
  }

  get droppedCount(): number {
    return this.dropped;
  }

  push(item: T): void {
    if (this.capacity <= 0) {
      this.dropped += 1;
      return;
    }
    if (this.count < this.capacity) {
      const index = (this.head + this.count) % this.capacity;
      this.items[index] = item;
      this.count += 1;
      return;
    }
    // Overwrite oldest item on overflow so callers are never blocked.
    this.items[this.head] = item;
    this.head = (this.head + 1) % this.capacity;
    this.dropped += 1;
  }

  take(maxCount: number): T[] {
    const taking = Math.min(this.count, maxCount);
    const out: T[] = [];
    for (let i = 0; i < taking; i += 1) {
      const item = this.items[this.head];
      this.items[this.head] = undefined;
      this.head = (this.head + 1) % this.capacity;
      if (item !== undefined) out.push(item);
    }
    this.count -= taking;
    return out;
  }
}

const NOOP_SPAN: OtelSpan = Object.freeze({
  context: null,
  traceparent: null,
  setAttribute() {},
  setAttributes() {},
  updateName() {},
  setStatus() {},
  end() {},
});

const msToNanos = (ms: number): bigint => BigInt(Math.round(ms)) * 1_000_000n;

function nowMono(): number {
  return typeof globalThis.performance?.now === 'function' ? globalThis.performance.now() : 0;
}

export function createOtelTracer(options: OtelTracerOptions): OtelTracer {
  const rawEndpoint = options.endpoint?.trim() ?? '';
  if (rawEndpoint === '' || !isValidOtelEndpoint(rawEndpoint)) {
    return {
      enabled: false,
      serviceName: options.serviceName,
      serviceVersion: options.serviceVersion,
      droppedCount: 0,
      queuedCount: 0,
      startSpan: () => NOOP_SPAN,
      flush: () => Promise.resolve(),
      close: () => Promise.resolve(),
    };
  }

  const tracesUrl = resolveTracesUrl(rawEndpoint);
  const clock = options.clock ?? systemClock;
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  const maxQueueSize = Math.max(1, options.maxQueueSize ?? DEFAULT_MAX_QUEUE_SIZE);
  const maxBatchSize = Math.max(1, Math.min(maxQueueSize, options.maxBatchSize ?? DEFAULT_MAX_BATCH_SIZE));
  const flushIntervalMs = Math.max(100, options.flushIntervalMs ?? DEFAULT_FLUSH_INTERVAL_MS);
  const exportTimeoutMs = Math.max(100, options.exportTimeoutMs ?? DEFAULT_EXPORT_TIMEOUT_MS);
  const scopeName = options.scopeName ?? DEFAULT_SCOPE_NAME;
  const resourceAttributes: readonly OtlpAttribute[] = [
    { key: 'service.name', value: { stringValue: options.serviceName } },
    { key: 'service.version', value: { stringValue: options.serviceVersion } },
  ];

  const buffer = new RingBuffer<StoredSpan>(maxQueueSize);
  let timer: ReturnType<typeof setInterval> | null = null;
  let flushPromise: Promise<void> | null = null;
  let closed = false;
  let errorReported = false;

  const reportError = (error: OtelExportError): void => {
    if (errorReported) return;
    errorReported = true;
    try {
      options.onError?.(error);
    } catch {
      // Never throw from the telemetry error callback.
    }
  };

  const stopTimer = (): void => {
    if (timer === null) return;
    clearInterval(timer);
    timer = null;
  };

  const ensureTimer = (): void => {
    if (closed || timer !== null) return;
    timer = setInterval(() => {
      void flush();
    }, flushIntervalMs);
    if (
      typeof timer === 'object' &&
      timer !== null &&
      'unref' in timer &&
      typeof timer.unref === 'function'
    ) {
      timer.unref();
    }
  };

  const serializeBatch = (batch: readonly StoredSpan[]): string =>
    JSON.stringify({
      resourceSpans: [
        {
          resource: { attributes: resourceAttributes },
          schemaUrl: OTEL_SCHEMA_URL,
          scopeSpans: [
            {
              scope: { name: scopeName },
              spans: batch.map((span) => ({
                traceId: span.traceId,
                spanId: span.spanId,
                ...(span.parentSpanId === undefined ? {} : { parentSpanId: span.parentSpanId }),
                name: redactStatusMessage(span.name),
                kind: span.kind,
                startTimeUnixNano: span.startTimeUnixNano,
                endTimeUnixNano: span.endTimeUnixNano,
                attributes: filterAllowedAttributes(span.attributes),
                status: span.status,
              })),
            },
          ],
        },
      ],
    });

  async function sendBatch(batch: readonly StoredSpan[]): Promise<boolean> {
    if (batch.length === 0) return true;
    try {
      const response = await fetchImpl(tracesUrl, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: serializeBatch(batch),
        signal: AbortSignal.timeout(exportTimeoutMs),
      });
      if (!response.ok) {
        reportError({
          message: `OTLP trace export failed with HTTP ${response.status}`,
          status: response.status,
        });
        return false;
      }
      errorReported = false;
      return true;
    } catch (error) {
      const message =
        error instanceof Error ? redactStatusMessage(error.message) : 'OTLP trace export failed';
      reportError({ message: message === '' ? 'OTLP trace export failed' : message });
      return false;
    }
  }

  async function drain(): Promise<void> {
    while (buffer.size > 0) {
      const batch = buffer.take(maxBatchSize);
      const ok = await sendBatch(batch);
      if (!ok) return;
    }
  }

  function flush(): Promise<void> {
    if (flushPromise !== null) return flushPromise;
    if (buffer.size === 0) return Promise.resolve();
    const run = drain().finally(() => {
      flushPromise = null;
    });
    flushPromise = run;
    return run;
  }

  function startSpan(initialName: string, spanOptions: StartSpanOptions = {}): OtelSpan {
    if (closed) return NOOP_SPAN;
    const parent =
      spanOptions.parent === undefined || spanOptions.parent === null
        ? null
        : typeof spanOptions.parent === 'string'
          ? parseTraceparent(spanOptions.parent)
          : parseTraceparent(formatTraceparent(spanOptions.parent));
    const context: TraceContext = {
      version: '00',
      traceId: parent?.traceId ?? randomHex(16, ALL_ZERO_TRACE_ID),
      spanId: randomHex(8, ALL_ZERO_SPAN_ID),
      traceFlags: parent?.traceFlags ?? '01',
    };
    const traceparent = formatTraceparent(context);
    const kind = spanOptions.kind ?? SPAN_KIND_INTERNAL;
    const startMs = clock.now().getTime();
    const startNs = msToNanos(startMs);
    const startPerf = nowMono();
    let name = initialName;
    let ended = false;
    let status: { readonly code: SpanStatusCode; readonly message?: string } = { code: SPAN_STATUS_UNSET };
    const attributes: Record<string, SpanAttributeValue> = {};

    const applyAttribute = (key: string, value: SpanAttributeValue): void => {
      if (ended || !OTEL_ALLOWED_ATTRIBUTES.has(key)) return;
      if (value === null || value === undefined || value === '') return;
      attributes[key] = value;
    };

    if (spanOptions.attributes !== undefined) {
      for (const [key, value] of Object.entries(spanOptions.attributes)) applyAttribute(key, value);
    }

    return {
      context,
      traceparent,
      setAttribute: applyAttribute,
      setAttributes(more) {
        for (const [key, value] of Object.entries(more)) applyAttribute(key, value);
      },
      updateName(next) {
        if (!ended && next !== '') name = next;
      },
      setStatus(code, message) {
        if (ended) return;
        if (message !== undefined && message !== '') {
          const clean = redactStatusMessage(message);
          status = clean === '' ? { code } : { code, message: clean };
        } else {
          status = { code };
        }
      },
      end() {
        if (ended) return;
        ended = true;
        if (closed) return;
        const clockEndNs = msToNanos(clock.now().getTime());
        const perfDeltaMs = Math.max(0, nowMono() - startPerf);
        const monoEndNs = startNs + BigInt(Math.round(perfDeltaMs * 1_000_000));
        const endNs = clockEndNs > monoEndNs ? clockEndNs : monoEndNs;
        buffer.push({
          traceId: context.traceId,
          spanId: context.spanId,
          ...(parent === null ? {} : { parentSpanId: parent.spanId }),
          name,
          kind,
          startTimeUnixNano: startNs.toString(),
          endTimeUnixNano: endNs.toString(),
          attributes,
          status,
        });
        ensureTimer();
        if (buffer.size >= maxBatchSize) void flush();
      },
    };
  }

  return {
    enabled: true,
    serviceName: options.serviceName,
    serviceVersion: options.serviceVersion,
    get droppedCount() {
      return buffer.droppedCount;
    },
    get queuedCount() {
      return buffer.size;
    },
    startSpan,
    flush,
    async close() {
      closed = true;
      stopTimer();
      await flush();
    },
  };
}
