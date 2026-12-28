/**
 * The configuration of the worker: that of the main server, which it runs in its own process, and a few
 * variables of its own. Chapter 25 section 5. It does not start when one is missing, wrong or unknown.
 */
import { readFileSync } from 'node:fs';
import { type Config, ConfigError, readConfig } from '@superseo/api';
import { otelEndpointSchema, otelServiceNameSchema } from '@superseo/api-contract/primitives';
import { z } from 'zod';
import { trialVariables } from './models_and_tests_jobs/trial-setup.ts';

const file = z.string().startsWith('/', { error: 'The full path of a file' });
const emptyAsUndefined = (value: unknown) => (value === '' ? undefined : value);

const own = z.object({
  /** How many jobs run at once. */
  WORKER_JOBS: z.coerce.number().int().min(1).max(100).default(6),
  /** The bucket that the nightly hash of the logs goes to, beside the backup (24 section 13). */
  R2_BUCKET_BACKUPS: z.string().min(1),
  /** The address of the outside checker, as a file, since who knows it can answer for the worker. */
  HEARTBEAT_URL_FILE: file,
  /** The notifier's two push services. */
  PUSH_TOKEN_FILE: file,
  WEBPUSH_PRIVATE_KEY_FILE: file,
  /** Optional bind IP for the worker's `/metrics` listener (default: auto-match the `data` network IP). */
  METRICS_BIND: z.preprocess(
    (value) => (value === '' || value === 'auto' ? undefined : value),
    z.union([z.ipv4(), z.ipv6()], { error: 'An IP address, auto, or empty' }).optional(),
  ),
  /** Optional coding-agent trial engine settings (`off` by default). */
  TRIALS_ENGINE: trialVariables.TRIALS_ENGINE,
  TRIALS_CONTAINER: z.preprocess(emptyAsUndefined, trialVariables.TRIALS_CONTAINER),
  TRIAL_KEYS_FILE: z.preprocess(emptyAsUndefined, trialVariables.TRIAL_KEYS_FILE),
  /** Optional OTLP/HTTP base URL for job tracing (25 section 14). Empty or unset disables tracing. */
  OTEL_EXPORTER_OTLP_ENDPOINT: otelEndpointSchema,
  /** Optional OpenTelemetry `service.name` override. Defaults to `superseo-worker`. */
  OTEL_SERVICE_NAME: otelServiceNameSchema,
});
type Own = z.output<typeof own>;
export type WorkerSecret = Exclude<Extract<keyof Own, `${string}_FILE`>, 'TRIAL_KEYS_FILE'>;

export interface TrialConfig {
  readonly engine: string;
  readonly container: string | null;
  /** Null when trials are off or no key file was provided. */
  readonly keys: string | null;
}

export interface WorkerConfig {
  /** The configuration of the main server. `api.hard` holds the hard form of the kill switches. */
  readonly api: Config;
  readonly jobs: number;
  readonly backupBucket: string;
  /** Explicit bind IP for `/metrics`, or undefined to auto-match the `data` network peer. */
  readonly metricsBind: string | undefined;
  readonly trials: TrialConfig;
  readonly otelExporterEndpoint: string | undefined;
  readonly otelServiceName: string | undefined;
  /** The text of a secret that only the worker has. */
  secret(name: WorkerSecret): string;
}

export function readWorkerConfig(
  environment: Readonly<Record<string, string | undefined>>,
  readFile: (path: string) => string = (path) => readFileSync(path, 'utf8'),
): WorkerConfig {
  const names = Object.keys(own.shape);
  const mine = Object.fromEntries(names.map((name) => [name, environment[name]]));
  const rest = Object.fromEntries(Object.entries(environment).filter(([name]) => !names.includes(name)));

  const problems: string[] = [];
  const secrets = new Map<string, string>();
  let trialKeys: string | null = null;
  const parsed = own.safeParse(mine);
  if (parsed.success) {
    for (const [name, path] of Object.entries(parsed.data)) {
      if (!name.endsWith('_FILE') || name === 'TRIAL_KEYS_FILE') continue;
      try {
        const text = readFile(String(path)).trim();
        if (text === '') problems.push(`${name}: the file ${path} is empty`);
        secrets.set(name, text);
      } catch {
        problems.push(`${name}: the file ${path} cannot be read`);
      }
    }
    const trialsOn = parsed.data.TRIALS_ENGINE !== 'off';
    const keysPath = parsed.data.TRIAL_KEYS_FILE;
    if (trialsOn && keysPath === undefined) {
      problems.push('TRIAL_KEYS_FILE: missing while TRIALS_ENGINE is on');
    } else if (keysPath !== undefined) {
      try {
        const text = readFile(keysPath).trim();
        if (text !== '') trialKeys = text;
        else if (trialsOn) problems.push(`TRIAL_KEYS_FILE: the file ${keysPath} is empty`);
      } catch {
        if (trialsOn) problems.push(`TRIAL_KEYS_FILE: the file ${keysPath} cannot be read`);
      }
    }
  } else {
    for (const { path, message } of parsed.error.issues) {
      const name = String(path[0]);
      problems.push(`${name}: ${mine[name] === undefined ? 'missing' : message}`);
    }
  }
  if (rest.ROUTE_TABLE !== undefined && rest.ROUTE_TABLE !== 'main') {
    problems.push('ROUTE_TABLE: the worker calls the main server’s operations, so it is main or left out');
  }
  if (problems.length > 0 || !parsed.success) throw new ConfigError(problems);
  return {
    api: readConfig({ ...rest, ROUTE_TABLE: 'main' }, readFile),
    jobs: parsed.data.WORKER_JOBS,
    backupBucket: parsed.data.R2_BUCKET_BACKUPS,
    metricsBind: parsed.data.METRICS_BIND,
    trials: {
      engine: parsed.data.TRIALS_ENGINE,
      container: parsed.data.TRIALS_CONTAINER ?? null,
      keys: trialKeys,
    },
    otelExporterEndpoint: parsed.data.OTEL_EXPORTER_OTLP_ENDPOINT,
    otelServiceName: parsed.data.OTEL_SERVICE_NAME,
    secret(name) {
      const text = secrets.get(name);
      if (text === undefined) throw new Error(`${name} is not a secret of the worker`);
      return text;
    },
  };
}
