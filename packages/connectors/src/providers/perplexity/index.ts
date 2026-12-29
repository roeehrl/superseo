/**
 * Perplexity API stand-in via the Sonar Chat Completions API (always searches).
 * Chapter 10 section 4.1: only by a person's choice, stored as `interface` = `api`, and never joined to a
 * consumer series. Returns the raw Chat Completions JSON consumed by `services/worker/src/sampling/engines/perplexity.api.ts`.
 *
 * https://docs.perplexity.ai/api-reference/chat-completions-post
 */
import { createHash } from 'node:crypto';
import { z } from 'zod';
import { type ConnectorContext, defineConnector, read } from '../../core/adapter.ts';
import type { FailedAnswer, OutgoingRequest, ReadError } from '../../core/http.ts';

const provider = 'perplexity';
const api = 'https://api.perplexity.ai';
const defaultModel = 'sonar';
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
    code: z.union([z.string(), z.number()]).nullish(),
  }),
});

const responseSchema = z
  .object({
    model: z.string().min(1),
    choices: z
      .array(
        z
          .object({
            message: z.object({ content: z.string() }).loose(),
          })
          .loose(),
      )
      .min(1),
    citations: z.array(z.string()).nullish(),
    search_results: z
      .array(
        z
          .object({
            url: z.string(),
            title: z.string().nullish(),
          })
          .loose(),
      )
      .nullish(),
    usage: z
      .object({
        cost: z
          .object({
            total_cost: z.number().nonnegative().optional(),
          })
          .loose()
          .optional(),
      })
      .loose()
      .optional(),
  })
  .loose();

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
  const { message, type, code } = parsed.data.error;
  const reason = code === undefined || code === null ? type : String(code);
  const kind: ReadError['kind'] | undefined =
    status === 401
      ? 'credential_refused'
      : status === 403
        ? 'forbidden'
        : status === 429
          ? 'rate_limited'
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

function recordCost(context: ConnectorContext, totalCost: number | undefined): void {
  if (totalCost !== undefined && Number.isFinite(totalCost) && totalCost >= 0) {
    context.cost(Math.round(totalCost * 1_000_000));
  }
}

async function ask(context: ConnectorContext, args: z.infer<typeof askArgs>) {
  const held = credentialSchema.parse(context.credential);
  const model = args.model ?? held.model ?? defaultModel;
  const country = isoCountry(args.country);
  const language = safeLanguage(args.language);
  const messages = [
    ...(language === null ? [] : [{ role: 'system', content: `Respond in ${language}.` }]),
    { role: 'user', content: args.prompt },
  ];
  const { body } = await context.http.send({
    method: 'POST',
    url: `${api}/chat/completions`,
    json: {
      model,
      messages,
      ...(country === null ? {} : { web_search_options: { user_location: { country } } }),
    },
    repeat: 'safe',
    timeout_ms: askTimeoutMs,
    answer: responseSchema,
  });
  recordCost(context, body.usage?.cost?.total_cost);
  return body;
}

async function checkKey(context: ConnectorContext): Promise<void> {
  const held = credentialSchema.parse(context.credential);
  const { body } = await context.http.send({
    method: 'POST',
    url: `${api}/chat/completions`,
    json: {
      model: held.model ?? defaultModel,
      max_tokens: 1,
      messages: [{ role: 'user', content: 'ok' }],
    },
    repeat: 'safe',
    answer: responseSchema,
  });
  recordCost(context, body.usage?.cost?.total_cost);
}

export default defineConnector({
  provider,
  hosts: ['api.perplexity.ai'],
  public_fields: ['model'],
  capabilities: [capability],
  limits: [{ name: 'requests', scope: 'connection', amount: 50, per_ms: 60_000, burst: 5 }],
  connect: {
    kind: 'key',
    fields: [
      { name: 'api_key', label: 'Perplexity API key', secret: true, required: true },
      { name: 'model', label: 'Model (defaults to sonar)', secret: false, required: false },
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
        external_name: 'Perplexity API',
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
