/**
 * The configuration of a runner (25 sections 2 and 5). `infra/runner/compose.yml` gives it, and the person changes
 * what is theirs in the file `.env` beside it. None of it is a secret: the keys are made on the machine.
 */
import { z } from 'zod';
import { ConfigError, filesHostVariable, lineOrigin, readVariables } from '../config.ts';
import type { Level } from '../log.ts';

const path = z.string().startsWith('/', { error: 'A full path' });

const variables = z.object({
  RUNNER_ORIGIN: lineOrigin,
  RUNNER_FILES_HOST: filesHostVariable,
  /** Baked into the image. `development` is what a person builds for themselves, which nobody signs. */
  RELEASE: z.string().min(1),
  /** The digest that the image was started by. */
  RUNNER_DIGEST: z
    .string()
    .regex(/^(?:sha256:[0-9a-f]{64})?$/, { error: 'A digest, such as sha256:1f0c...' })
    .default(''),
  RUNNER_IMAGE_KIND: z.enum(['container', 'vm']).default('container'),
  RUNNER_MAX_SESSIONS: z.coerce.number().int().min(1).max(10).default(2),
  LOG_LEVEL: z.enum(['debug', 'info', 'warn', 'error']).default('info'),
  RUNNER_CHROMIUM: path.default('/usr/lib/chromium/chromium'),
  /** Two volumes: the keys, and what they open. */
  RUNNER_KEYS_DIR: path.default('/keys'),
  RUNNER_DATA_DIR: path.default('/data'),
  /** In memory. */
  RUNNER_WORK_DIR: path.default('/work'),
  /** Folders of the machine: the person's list of sites, and the signed release, both read-only. */
  RUNNER_CONFIG_DIR: path.default('/config'),
  RUNNER_RELEASE_DIR: path.default('/release'),
  /** What this program hands to the updater outside, and what the updater says of it. */
  RUNNER_OFFERS_DIR: path.default('/offers'),
  RUNNER_RESULTS_DIR: path.default('/results'),
  PORT: z.coerce.number().int().min(1).max(65_535).default(8080),
});

export interface RunnerFolders {
  readonly keys: string;
  readonly data: string;
  readonly config: string;
  readonly release: string;
  readonly offers: string;
  readonly results: string;
}
export interface RunnerConfig {
  readonly origin: string;
  readonly files_host: string;
  readonly release: string;
  readonly digest: string | null;
  readonly image_kind: 'container' | 'vm';
  readonly sessions_most: number;
  readonly level: Level;
  readonly chromium: string;
  readonly work: string;
  readonly folders: RunnerFolders;
  readonly port: number;
}

export function readRunnerConfig(environment: Readonly<Record<string, string | undefined>>): RunnerConfig {
  const problems: string[] = [];
  const data = readVariables(variables, environment, problems);
  if (problems.length > 0) throw new ConfigError(problems);
  return {
    origin: data.RUNNER_ORIGIN,
    files_host: data.RUNNER_FILES_HOST,
    release: data.RELEASE,
    digest: data.RUNNER_DIGEST === '' ? null : data.RUNNER_DIGEST,
    image_kind: data.RUNNER_IMAGE_KIND,
    sessions_most: data.RUNNER_MAX_SESSIONS,
    level: data.LOG_LEVEL,
    chromium: data.RUNNER_CHROMIUM,
    work: data.RUNNER_WORK_DIR,
    folders: {
      keys: data.RUNNER_KEYS_DIR,
      data: data.RUNNER_DATA_DIR,
      config: data.RUNNER_CONFIG_DIR,
      release: data.RUNNER_RELEASE_DIR,
      offers: data.RUNNER_OFFERS_DIR,
      results: data.RUNNER_RESULTS_DIR,
    },
    port: data.PORT,
  };
}
