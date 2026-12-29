/**
 * ChatGPT API stand-in via OpenAI's Responses API with the built-in `web_search` tool enabled.
 * Chapter 10 section 4.1: only by a person's choice, stored as `interface` = `api`, and never joined to a
 * consumer series. Returns the raw Responses API JSON consumed by `services/worker/src/sampling/engines/chatgpt.api.ts`.
 *
 * https://platform.openai.com/docs/api-reference/responses
 * https://platform.openai.com/docs/guides/tools-web-search
 */
import { createHash } from 'node:crypto';
import { z } from 'zod';
import { type ConnectorContext, defineConnector, read } from '../../core/adapter.ts';
import type { FailedAnswer, OutgoingRequest, ReadError } from '../../core/http.ts';

const provider = 'chatgpt';
const api = 'https://api.openai.com/v1';
const defaultModel = 'gpt-4.1';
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
    type: z.string().optional(),
    code: z.string().nullish(),
  }),
});

const modelsSchema = z.object({
  data: z.array(z.object({ id: z.string() })),
});

const responseSchema = z
  .object({
    model: z.string().min(1),
    output: z
      .array(
        z.union([
          z
            .object({
              type: z.literal('web_search_call'),
              action: z
                .object({
                  query: z.string().optional(),
                  queries: z.array(z.string()).optional(),
                })
                .loose()
                .nullish(),
            })
            .loose(),
          z
            .object({
              type: z.literal('message'),
              content: z.array(
                z.union([
                  z
                    .object({
                      type: z.literal('output_text'),
                      text: z.string(),
                      annotations: z
                        .array(
                          z
                            .object({
                              type: z.string(),
                              url: z.string().optional(),
                              title: z.string().nullish(),
                            })
                            .loose(),
                        )
                        .optional(),
                    })
                    .loose(),
                  z.object({ type: z.literal('refusal'), refusal: z.string() }).loose(),
                ]),
              ),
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
        input_tokens_details: z
          .object({ cached_tokens: z.number().nonnegative().optional() })
          .loose()
          .optional(),
      })
      .loose()
      .optional(),
  })
  .loose();

/** Dollars per 1M tokens (and micros per web_search call). Longest prefix wins when matching versioned model ids. */
const tokenRates: readonly (readonly [prefix: string, input: number, cachedInput: number, output: number])[] =
  [
    ['gpt-4.1-nano', 0.1, 0.025, 0.4],
    ['gpt-4.1-mini', 0.4, 0.1, 1.6],
    ['gpt-4.1', 2, 0.5, 8],
    ['gpt-4o-mini', 0.15, 0.075, 0.6],
    ['gpt-4o', 2.5, 1.25, 10],
    ['gpt-5-nano', 0.05, 0.005, 0.4],
    ['gpt-5-mini', 0.25, 0.025, 2],
    ['gpt-5', 1.25, 0.125, 10],
  ];
const defaultRate = tokenRates[2] as (typeof tokenRates)[number];
const webSearchMicros = 10_000;

function recordCost(context: ConnectorContext, body: z.infer<typeof responseSchema>): void {
  const searches = body.output.filter((item) => item.type === 'web_search_call').length;
  const usage = body.usage;
  if (usage === undefined && searches === 0) return;
  const [, inputRate, cachedRate, outputRate] =
    tokenRates.find(([prefix]) => body.model === prefix || body.model.startsWith(`${prefix}-`)) ??
    defaultRate;
  const inputTokens = usage?.input_tokens ?? 0;
  const cachedTokens = Math.min(inputTokens, usage?.input_tokens_details?.cached_tokens ?? 0);
  const outputTokens = usage?.output_tokens ?? 0;
  const micros =
    (inputTokens - cachedTokens) * inputRate +
    cachedTokens * cachedRate +
    outputTokens * outputRate +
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
  headers.set('authorization', `Bearer ${api_key}`);
}

function readError({ status, body }: FailedAnswer): ReadError | null {
  const parsed = errorSchema.safeParse(body);
  if (!parsed.success) return null;
  const { message, code, type } = parsed.data.error;
  const reason = code ?? type ?? undefined;
  const kind: ReadError['kind'] | undefined =
    status === 401 || code === 'invalid_api_key'
      ? 'credential_refused'
      : code === 'insufficient_quota'
        ? 'quota_spent'
        : status === 429 || code === 'rate_limit_exceeded'
          ? 'rate_limited'
          : status === 403
            ? 'forbidden'
            : status === 404
              ? 'not_found'
              : status >= 500
                ? 'unavailable'
                : undefined;
  return {
    ...(kind === undefined ? {} : { kind }),
    ...(reason === undefined ? {} : { code: reason }),
    ...(message === undefined ? {} : { message }),
  };
}

async function ask(context: ConnectorContext, args: z.infer<typeof askArgs>) {
  const held = credentialSchema.parse(context.credential);
  const model = args.model ?? held.model ?? defaultModel;
  const country = isoCountry(args.country);
  const language = safeLanguage(args.language);
  const webSearchTool = {
    type: 'web_search',
    ...(country === null ? {} : { user_location: { type: 'approximate', country } }),
  };
  const { body } = await context.http.send({
    method: 'POST',
    url: `${api}/responses`,
    json: {
      model,
      input: args.prompt,
      ...(language === null ? {} : { instructions: `Respond in ${language}.` }),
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
    answer: modelsSchema,
  });
}

export default defineConnector({
  provider,
  hosts: ['api.openai.com'],
  public_fields: ['model'],
  capabilities: [capability],
  limits: [{ name: 'requests', scope: 'connection', amount: 60, per_ms: 60_000, burst: 10 }],
  connect: {
    kind: 'key',
    fields: [
      { name: 'api_key', label: 'OpenAI API key', secret: true, required: true },
      { name: 'model', label: 'Model (defaults to gpt-4.1)', secret: false, required: false },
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
        external_name: 'OpenAI API',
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
