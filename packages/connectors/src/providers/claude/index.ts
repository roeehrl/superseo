/**
 * Claude API stand-in via Anthropic's Messages API with the `web_search` server tool enabled.
 * Chapter 10 section 4.1: only by a person's choice, stored as `interface` = `api`, and never joined to a
 * consumer series. Returns the raw Messages API JSON consumed by `services/worker/src/sampling/engines/claude.api.ts`.
 *
 * https://docs.anthropic.com/en/api/messages
 * https://docs.anthropic.com/en/docs/build-with-claude/tool-use/web-search-tool
 */
import { createHash } from 'node:crypto';
import { z } from 'zod';
import { type ConnectorContext, defineConnector, read } from '../../core/adapter.ts';
import type { FailedAnswer, OutgoingRequest, ReadError } from '../../core/http.ts';

const provider = 'claude';
const api = 'https://api.anthropic.com/v1';
const apiVersion = '2023-06-01';
const defaultModel = 'claude-sonnet-5-6';
const defaultMaxTokens = 2_048;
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
    type: z.string().optional(),
    message: z.string().optional(),
  }),
});

const modelsSchema = z.object({
  data: z.array(z.object({ id: z.string() })),
});

const foundSchema = z
  .object({
    type: z.string(),
    url: z.string().optional(),
    title: z.string().nullish(),
  })
  .loose();

const responseSchema = z
  .object({
    model: z.string().min(1),
    content: z
      .array(
        z.union([
          z
            .object({
              type: z.literal('text'),
              text: z.string(),
              citations: z.array(foundSchema).nullish(),
            })
            .loose(),
          z
            .object({
              type: z.literal('server_tool_use'),
              name: z.string(),
              input: z.object({ query: z.string().optional() }).loose(),
            })
            .loose(),
          z
            .object({
              type: z.literal('web_search_tool_result'),
              content: z.union([z.array(foundSchema), z.object({}).loose()]),
            })
            .loose(),
          z.object({ type: z.string() }).loose(),
        ]),
      )
      .min(1),
    usage: z
      .object({
        input_tokens: z.number().nonnegative().optional(),
        output_tokens: z.number().nonnegative().optional(),
        cache_read_input_tokens: z.number().nonnegative().optional(),
        cache_creation_input_tokens: z.number().nonnegative().optional(),
        server_tool_use: z
          .object({ web_search_requests: z.number().nonnegative().optional() })
          .loose()
          .optional(),
      })
      .loose()
      .optional(),
  })
  .loose();

/** Dollars per 1M tokens (matches packages/llm/src/catalogue.ts), plus $10 per 1,000 web searches. */
const tokenRates: readonly (readonly [
  prefix: string,
  input: number,
  output: number,
  cacheRead: number,
  cacheWrite: number,
])[] = [
  ['claude-opus-5-6', 4, 20, 0.2, 5],
  ['claude-sonnet-5-6', 2, 10, 0.1, 2.5],
  ['claude-haiku-5-5', 0.1, 0.5, 0.01, 0.125],
  ['claude-opus-4', 15, 75, 1.5, 18.75],
  ['claude-sonnet-4', 3, 15, 0.3, 3.75],
  ['claude-haiku-4', 1, 5, 0.1, 1.25],
];
const defaultRate = tokenRates[1] as (typeof tokenRates)[number];
const webSearchMicros = 10_000;

function recordCost(context: ConnectorContext, body: z.infer<typeof responseSchema>): void {
  const searches =
    body.usage?.server_tool_use?.web_search_requests ??
    body.content.filter((item) => item.type === 'server_tool_use' && item.name === 'web_search').length;
  const usage = body.usage;
  if (usage === undefined && searches === 0) return;
  const [, inputRate, outputRate, cacheReadRate, cacheWriteRate] =
    tokenRates.find(([prefix]) => body.model === prefix || body.model.startsWith(`${prefix}-`)) ??
    defaultRate;
  const micros =
    (usage?.input_tokens ?? 0) * inputRate +
    (usage?.output_tokens ?? 0) * outputRate +
    (usage?.cache_read_input_tokens ?? 0) * cacheReadRate +
    (usage?.cache_creation_input_tokens ?? 0) * cacheWriteRate +
    searches * webSearchMicros;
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
  headers.set('x-api-key', api_key);
  headers.set('anthropic-version', apiVersion);
}

const errorKinds: Readonly<Record<string, ReadError['kind']>> = {
  authentication_error: 'credential_refused',
  permission_error: 'forbidden',
  not_found_error: 'not_found',
  rate_limit_error: 'rate_limited',
  overloaded_error: 'unavailable',
  invalid_request_error: 'invalid',
};

function readError({ status, body }: FailedAnswer): ReadError | null {
  if (status === 529) {
    const parsed = errorSchema.safeParse(body);
    return {
      kind: 'unavailable',
      code: parsed.success ? (parsed.data.error.type ?? 'overloaded_error') : 'overloaded_error',
      ...(parsed.success && parsed.data.error.message !== undefined
        ? { message: parsed.data.error.message }
        : {}),
    };
  }
  const parsed = errorSchema.safeParse(body);
  if (!parsed.success) return null;
  const { type, message } = parsed.data.error;
  const kind = type === undefined ? undefined : errorKinds[type];
  return {
    ...(kind === undefined ? {} : { kind }),
    ...(type === undefined ? {} : { code: type }),
    ...(message === undefined ? {} : { message }),
  };
}

async function ask(context: ConnectorContext, args: z.infer<typeof askArgs>) {
  const held = credentialSchema.parse(context.credential);
  const model = args.model ?? held.model ?? defaultModel;
  const country = isoCountry(args.country);
  const language = safeLanguage(args.language);
  const webSearchTool = {
    type: 'web_search_20250305',
    name: 'web_search',
    max_uses: 5,
    ...(country === null ? {} : { user_location: { type: 'approximate', country } }),
  };
  const { body } = await context.http.send({
    method: 'POST',
    url: `${api}/messages`,
    json: {
      model,
      max_tokens: defaultMaxTokens,
      ...(language === null ? {} : { system: `Respond in ${language}.` }),
      messages: [{ role: 'user', content: args.prompt }],
      tools: [webSearchTool],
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
    query: { limit: 1 },
    answer: modelsSchema,
  });
}

export default defineConnector({
  provider,
  hosts: ['api.anthropic.com'],
  public_fields: ['model'],
  capabilities: [capability],
  limits: [{ name: 'requests', scope: 'connection', amount: 50, per_ms: 60_000, burst: 5 }],
  connect: {
    kind: 'key',
    fields: [
      { name: 'api_key', label: 'Anthropic API key', secret: true, required: true },
      { name: 'model', label: 'Model (defaults to claude-sonnet-5-6)', secret: false, required: false },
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
        external_name: 'Anthropic API',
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
