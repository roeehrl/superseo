/**
 * The configuration: environment variables, checked at the start. Chapter 25 section 5. A program does not
 * start when a variable is missing, wrong or unknown. A secret is a file, and the variable names its path.
 */
import { readFileSync } from 'node:fs';
import { otelEndpointSchema, otelServiceNameSchema } from '@superseo/api-contract/primitives';
import { z } from 'zod';
import { readBrokerKeys } from './domain/browser/broker-keys.ts';

const origin = z.url().refine((value) => URL.canParse(value) && new URL(value).origin === value, {
  error: 'An origin: the scheme and the host, with no path and no slash at the end',
});
const file = z.string().startsWith('/', { error: 'The full path of a file' });
const onOff = z.enum(['on', 'off']);
/** One that cannot be read stops the program here, and not the cloud broker at its first dial-in. */
const brokerKeys = z.string().superRefine((text, ctx) => {
  try {
    readBrokerKeys(text);
  } catch {
    ctx.addIssue({ code: 'custom', message: 'One or two pairs <Ed25519>:<X25519> of 32 bytes in base64' });
  }
});

const shared = {
  APP_ORIGIN: origin,
  API_ORIGIN: origin,
  ADMIN_ORIGIN: origin,
  ADMIN_API_ORIGIN: origin,
  RUNNER_ORIGIN: origin,
  RELEASE: z.string().min(1),
  /**
   * What this machine is. The live key of the payment provider is taken in production alone, and the key lies in the
   * database, which a restored backup carries to another machine. So there is no value for one who left it out.
   */
  DEPLOYMENT: z.enum(['production', 'staging', 'development']),
  DATABASE_URL_FILE: file,
  REDIS_URL_FILE: file,
  R2_ACCOUNT: z.string().min(1),
  R2_BUCKET_FILES: z.string().min(1),
  R2_KEY_FILE: file,
  MASTER_KEY_FILE: file,
  PASS_SIGNING_KEY_FILE: file,
  SESSION_SECRET_FILE: file,
  SIGNIN_GOOGLE_CLIENT: z.string().min(1),
  SIGNIN_GOOGLE_SECRET_FILE: file,
  MAIL_FROM: z.string().min(3),
  MAIL_KEY_FILE: file,
  MCP: onOff.default('on'),
  OUTBOUND: onOff.default('on'),
  AGENTS: onOff.default('on'),
  LOG_LEVEL: z.enum(['debug', 'info', 'warn', 'error']).default('info'),
  /** Optional OTLP/HTTP base URL for request and operation tracing (25 section 14). Empty or unset disables tracing. */
  OTEL_EXPORTER_OTLP_ENDPOINT: otelEndpointSchema,
  /** Optional OpenTelemetry `service.name` override. Defaults to `superseo-api` or `superseo-admin-api`. */
  OTEL_SERVICE_NAME: otelServiceNameSchema,
};

const schema = z.discriminatedUnion('ROUTE_TABLE', [
  z.strictObject({
    ROUTE_TABLE: z.literal('main'),
    ...shared,
    MAIL_REPORT_SECRET_FILE: file,
    WEBPUSH_PUBLIC_KEY: z.string().min(1),
    /** Of the cloud broker, the newest pair first (24 section 8). Left out: this platform has no cloud broker. */
    BROKER_PUBLIC_KEYS: brokerKeys.optional(),
    /** The SearXNG that searches the open web (22 section 17). It is the service of the stack, unless this says another. */
    WEB_SEARCH_ORIGIN: origin.default('http://searxng:8080'),
  }),
  z.strictObject({ ROUTE_TABLE: z.literal('admin'), ...shared }),
]);

/**
 * What a system, Node, a package manager and a container put into the environment of every program.
 * `__CF_USER_TEXT_ENCODING` is of macOS, which gives it to a program that is started without it, also after `env -i`.
 */
const notOurs =
  /^(?:PATH|HOME|PWD|OLDPWD|SHLVL|SHELL|USER|LOGNAME|HOSTNAME|TERM|COLORTERM|LANG|LANGUAGE|LC_.*|TZ|TMPDIR|_|__CF_USER_TEXT_ENCODING|NODE_.*|YARN_VERSION|npm_.*|PNPM_.*|COREPACK_.*|INIT_CWD|XDG_.*|HTTPS?_PROXY|https?_proxy|NO_PROXY|no_proxy|SSL_CERT_FILE|SSL_CERT_DIR)$/;

type Values = z.output<typeof schema>;
export type SecretFile = Extract<keyof Extract<Values, { ROUTE_TABLE: 'main' }>, `${string}_FILE`>;

export interface Config {
  readonly server: 'main' | 'admin';
  /** The origin of this server's app, and of this server. */
  readonly appOrigin: string;
  readonly apiOrigin: string;
  readonly values: Values;
  readonly hard: { readonly mcp: boolean; readonly outbound: boolean; readonly agents: boolean };
  /** The text of a secret's file, without the line break at its end. */
  secret(name: SecretFile): string;
}

export class ConfigError extends Error {
  constructor(problems: readonly string[]) {
    super(`The configuration is wrong:\n${problems.map((problem) => `  ${problem}`).join('\n')}`);
    this.name = 'ConfigError';
  }
}

export function readConfig(
  environment: Readonly<Record<string, string | undefined>>,
  readFile: (path: string) => string = (path) => readFileSync(path, 'utf8'),
): Config {
  const ours = Object.fromEntries(
    Object.entries(environment).filter(([name, value]) => value !== undefined && !notOurs.test(name)),
  );
  const parsed = schema.safeParse(ours);
  if (!parsed.success) {
    throw new ConfigError(
      parsed.error.issues.flatMap((issue) =>
        issue.code === 'unrecognized_keys'
          ? issue.keys.map((key) => `${key}: not a variable of this program`)
          : [
              `${issue.path.join('.')}: ${ours[String(issue.path[0])] === undefined ? 'missing' : issue.message}`,
            ],
      ),
    );
  }
  const values = parsed.data;
  const secrets = new Map<string, string>();
  const problems: string[] = [];
  for (const [name, path] of Object.entries(values)) {
    if (!name.endsWith('_FILE')) continue;
    try {
      const text = readFile(path).replace(/\r?\n$/, '');
      if (text === '') problems.push(`${name}: the file ${path} is empty`);
      secrets.set(name, text);
    } catch {
      problems.push(`${name}: the file ${path} cannot be read`);
    }
  }
  if (problems.length > 0) throw new ConfigError(problems);
  const main = values.ROUTE_TABLE === 'main';
  return {
    server: values.ROUTE_TABLE,
    appOrigin: main ? values.APP_ORIGIN : values.ADMIN_ORIGIN,
    apiOrigin: main ? values.API_ORIGIN : values.ADMIN_API_ORIGIN,
    values,
    hard: { mcp: values.MCP === 'on', outbound: values.OUTBOUND === 'on', agents: values.AGENTS === 'on' },
    secret(name) {
      const text = secrets.get(name);
      if (text === undefined) throw new Error(`${name} is not a secret of the ${values.ROUTE_TABLE} server`);
      return text;
    },
  };
}
