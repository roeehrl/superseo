/**
 * Gemini API stand-in via Google's Generative Language API with Google Search grounding enabled.
 * Chapter 10 section 4.1: only by a person's choice, stored as `interface` = `api`, and never joined to a
 * consumer series. Returns the raw `generateContent` JSON consumed by `services/worker/src/sampling/engines/gemini.api.ts`.
 *
 * https://ai.google.dev/api/generate-content
 * https://ai.google.dev/gemini-api/docs/google-search
 */
import { createHash } from 'node:crypto';
import { z } from 'zod';
import { type ConnectorContext, defineConnector, read } from '../../core/adapter.ts';
import type { FailedAnswer, OutgoingRequest, ReadError } from '../../core/http.ts';

const provider = 'gemini';
const api = 'https://generativelanguage.googleapis.com/v1beta';
const defaultModel = 'gemini-2.5-flash';
const capability = 'answers.read';
const askTimeoutMs = 120_000;

const modelName = z
  .string()
  .trim()
  .regex(/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,119}$/);
const optionalModel = z.preprocess(
  (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
  modelName.optional(),
);
const credentialSchema = z.object({
  api_key: z.string().trim().min(1),
  model: optionalModel,
});

const askArgs = z.strictObject({
  prompt: z.string().trim().min(1).max(16_000),
  country: z.string().trim().max(8).default(''),
  language: z.string().trim().max(16).default(''),
  model: modelName.optional(),
});

const errorSchema = z.object({
  error: z.object({
    message: z.string().optional(),
    status: z.string().optional(),
    details: z
      .array(
        z.object({
          reason: z.string().optional(),
          retryDelay: z.string().optional(),
        }),
      )
      .optional(),
  }),
});

const modelsSchema = z.object({
  models: z.array(z.object({ name: z.string() })),
});

const responseSchema = z
  .object({
    modelVersion: z.string().min(1),
    candidates: z
      .array(
        z
          .object({
            content: z
              .object({
                parts: z.array(
                  z
                    .object({
                      text: z.string().optional(),
                      thought: z.boolean().optional(),
                    })
                    .loose(),
                ),
              })
              .loose(),
            groundingMetadata: z
              .object({
                webSearchQueries: z.array(z.string()).optional(),
                groundingChunks: z
                  .array(
                    z
                      .object({
                        web: z
                          .object({
                            uri: z.string().optional(),
                            title: z.string().optional(),
                          })
                          .loose()
                          .optional(),
                      })
                      .loose(),
                  )
                  .optional(),
                groundingSupports: z
                  .array(
                    z
                      .object({
                        groundingChunkIndices: z.array(z.number()).optional(),
                      })
                      .loose(),
                  )
                  .optional(),
              })
              .loose()
              .optional(),
          })
          .loose(),
      )
      .min(1),
    usageMetadata: z
      .object({
        promptTokenCount: z.number().nonnegative().optional(),
        candidatesTokenCount: z.number().nonnegative().optional(),
        thoughtsTokenCount: z.number().nonnegative().optional(),
        cachedContentTokenCount: z.number().nonnegative().optional(),
      })
      .loose()
      .optional(),
  })
  .loose();

/** Dollars per 1M tokens, plus $35 per 1,000 grounded prompts using Google Search. */
const tokenRates: readonly (readonly [prefix: string, input: number, cachedInput: number, output: number])[] =
  [
    ['gemini-2.5-flash-lite', 0.1, 0.025, 0.4],
    ['gemini-2.5-flash', 0.3, 0.075, 2.5],
    ['gemini-2.5-pro', 1.25, 0.3125, 10],
  ];
const defaultRate = tokenRates[1] as (typeof tokenRates)[number];
const searchGroundingMicros = 35_000;

function recordCost(context: ConnectorContext, body: z.infer<typeof responseSchema>): void {
  const hasSearch = body.candidates.some(
    (candidate) => (candidate.groundingMetadata?.webSearchQueries?.length ?? 0) > 0,
  );
  const usage = body.usageMetadata;
  if (usage === undefined && !hasSearch) return;
  const [, inputRate, cachedRate, outputRate] =
    tokenRates.find(
      ([prefix]) => body.modelVersion === prefix || body.modelVersion.startsWith(`${prefix}-`),
    ) ?? defaultRate;
  const promptTokens = usage?.promptTokenCount ?? 0;
  const cachedTokens = Math.min(promptTokens, usage?.cachedContentTokenCount ?? 0);
  const outputTokens = (usage?.candidatesTokenCount ?? 0) + (usage?.thoughtsTokenCount ?? 0);
  const micros =
    (promptTokens - cachedTokens) * inputRate +
    cachedTokens * cachedRate +
    outputTokens * outputRate +
    (hasSearch ? searchGroundingMicros : 0);
  if (Number.isFinite(micros) && micros >= 0) context.cost(Math.round(micros));
}

const keyFingerprint = (key: string) => createHash('sha256').update(key).digest('hex').slice(0, 16);

const isoCountry = (value: string): string | null => {
  const code = value.trim().toUpperCase();
  return /^[A-Z]{2}$/.test(code) ? code : null;
};

const safeLanguage = (value: string): string | null => {
  const tag = value.trim();
  return /^[a-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/.test(tag) ? tag : null;
};

function authorize(context: ConnectorContext, { headers }: OutgoingRequest): void {
  const { api_key } = credentialSchema.parse(context.credential);
  headers.set('x-goog-api-key', api_key);
}

const keyRefusedReasons = new Set([
  'API_KEY_INVALID',
  'API_KEY_EXPIRED',
  'API_KEY_SERVICE_BLOCKED',
  'API_KEY_IP_ADDRESS_BLOCKED',
  'API_KEY_HTTP_REFERRER_BLOCKED',
]);

function readError({ status, headers, body }: FailedAnswer): ReadError | null {
  const parsed = errorSchema.safeParse(body);
  if (!parsed.success) return null;
  const { message, status: rpcStatus, details = [] } = parsed.data.error;
  const keyRefused = details.find((item) => item.reason !== undefined && keyRefusedReasons.has(item.reason));
  const kind: ReadError['kind'] | undefined =
    keyRefused !== undefined || rpcStatus === 'UNAUTHENTICATED' || status === 401
      ? 'credential_refused'
      : rpcStatus === 'PERMISSION_DENIED' || status === 403
        ? 'forbidden'
        : rpcStatus === 'RESOURCE_EXHAUSTED' || status === 429
          ? 'rate_limited'
          : rpcStatus === 'NOT_FOUND' || status === 404
            ? 'not_found'
            : rpcStatus === 'INVALID_ARGUMENT'
              ? 'invalid'
              : rpcStatus === 'UNAVAILABLE' || rpcStatus === 'INTERNAL' || status >= 500
                ? 'unavailable'
                : undefined;
  const delay = details.find((item) => item.retryDelay !== undefined)?.retryDelay;
  const sent = Date.parse(headers.get('date') ?? '');
  const delaySeconds = delay === undefined ? Number.NaN : Number.parseFloat(delay);
  const retry_at =
    Number.isFinite(delaySeconds) && delaySeconds >= 0 && !Number.isNaN(sent)
      ? new Date(sent + Math.ceil(delaySeconds * 1000))
      : undefined;
  const code = keyRefused?.reason ?? rpcStatus;
  return {
    ...(kind === undefined ? {} : { kind }),
    ...(code === undefined ? {} : { code }),
    ...(message === undefined ? {} : { message }),
    ...(retry_at === undefined ? {} : { retry_at }),
  };
}

async function ask(context: ConnectorContext, args: z.infer<typeof askArgs>) {
  const held = credentialSchema.parse(context.credential);
  const model = args.model ?? held.model ?? defaultModel;
  const country = isoCountry(args.country);
  const language = safeLanguage(args.language);
  const hints: string[] = [];
  if (language !== null) hints.push(`Respond in ${language}.`);
  if (country !== null) hints.push(`Assume the user is in ${country}.`);
  const { body } = await context.http.send({
    method: 'POST',
    url: `${api}/models/${encodeURIComponent(model)}:generateContent`,
    json: {
      contents: [{ role: 'user', parts: [{ text: args.prompt }] }],
      ...(hints.length === 0 ? {} : { systemInstruction: { parts: [{ text: hints.join(' ') }] } }),
      tools: [{ google_search: {} }],
    },
    repeat: 'safe',
    timeout_ms: askTimeoutMs,
    answer: responseSchema,
  });
  recordCost(context, body);
  return body;
}

async function checkKey(context: ConnectorContext): Promise<void> {
  await context.http.send({
    url: `${api}/models`,
    query: { pageSize: 1 },
    answer: modelsSchema,
  });
}

export default defineConnector({
  provider,
  hosts: ['generativelanguage.googleapis.com'],
  public_fields: ['model'],
  capabilities: [capability],
  limits: [{ name: 'requests', scope: 'connection', amount: 60, per_ms: 60_000, burst: 10 }],
  connect: {
    kind: 'key',
    fields: [
      { name: 'api_key', label: 'Gemini API key', secret: true, required: true },
      { name: 'model', label: 'Model (defaults to gemini-2.5-flash)', secret: false, required: false },
    ],
    async accept(context, { values }) {
      const api_key = (values.api_key ?? '').trim();
      const rawModel = (values.model ?? '').trim();
      const credential = credentialSchema.parse({
        api_key,
        ...(rawModel === '' ? {} : { model: rawModel }),
      });
      await checkKey(context);
      return {
        credential,
        expires_at: null,
        ends_at: null,
        external_id: `${provider}:${keyFingerprint(credential.api_key)}`,
        external_name: 'Gemini API',
        scopes: [],
        can_write: false,
        resources: [],
      };
    },
  },
  authorize,
  readError,
  async check(context) {
    await checkKey(context);
    return {
      capabilities: { [capability]: { state: 'works' } },
      quota_used: null,
    };
  },
  reads: {
    ask: read({ args: askArgs, capability, run: ask }),
  },
  writes: {},
});
