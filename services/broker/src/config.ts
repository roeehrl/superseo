/**
 * The configuration of the cloud broker (25 section 5). It does not start when a variable is missing, wrong or
 * unknown, and it says every problem at once. A secret comes as the path of a file.
 */
import { readFileSync } from 'node:fs';
import { isIP } from 'node:net';
import { type KeyPair, type PinnedPassKey, publicHalf, rawKeySchema } from '@superseo/browser-protocol';
import { z } from 'zod';
import { filesHost, filesHostPattern } from './files-fetch.ts';
import type { Level } from './log.ts';

const path = z.string().startsWith('/', { error: 'A full path' });

/** Codes and pictures of pages travel on the line, so it is in clear only to a name of one container network. */
const isInside = (origin: string) => {
  const { protocol, hostname } = new URL(origin);
  const isName = !hostname.includes('.') && isIP(hostname.replace(/^\[|\]$/g, '')) === 0;
  return protocol === 'https:' || isName;
};
/** RUNNER_ORIGIN of both programs. */
export const lineOrigin = z
  .url({ protocol: /^https?$/ })
  .refine(isInside, { error: 'Begins with https://' })
  .transform((text) => new URL(text).origin);
/** The host of the platform's file store: BROKER_FILES_HOST and RUNNER_FILES_HOST. */
export const filesHostVariable = z
  .string()
  .regex(filesHostPattern, { error: 'A host, such as *.r2.cloudflarestorage.com' })
  .default(filesHost);

const variables = z.object({
  /** The address that runners and the broker dial, such as http://api:8080 inside the network. */
  RUNNER_ORIGIN: lineOrigin,
  RELEASE: z.string().min(1),
  LOG_LEVEL: z.enum(['debug', 'info', 'warn', 'error']).default('info'),
  /** 25 section 2: two at once, signed-in and open-web together. */
  BROKER_MAX_SESSIONS: z.coerce.number().int().min(1).max(20).default(2),
  /** 32 bytes in base64 each: the Ed25519 key it proves itself with, and the X25519 key that secrets are sealed to. */
  BROKER_IDENTITY_KEY_FILE: path,
  BROKER_SEALING_KEY_FILE: path,
  /**
   * The public halves of the keys in PASS_SIGNING_KEY_FILE of the API, in base64, with a comma between two. What
   * the line names is believed only with one of these behind it.
   */
  BROKER_PASS_KEYS: z
    .string()
    .transform((text) => text.split(',').map((key) => key.trim()))
    .pipe(z.array(rawKeySchema).min(1).max(5)),
  BROKER_FILES_HOST: filesHostVariable,
  /** The mount of the volume `profiles`, which no other container has. */
  BROKER_PROFILES_DIR: path.default('/profiles'),
  /** In memory, and gone when the program ends. */
  BROKER_WORK_DIR: path.default('/work'),
  BROKER_CHROMIUM: path.default('/usr/lib/chromium/chromium'),
  PORT: z.coerce.number().int().min(1).max(65_535).default(8080),
});

/** What every container has by itself. */
const ofMachine =
  /^(?:PATH|HOME|HOSTNAME|USER|LOGNAME|SHELL|PWD|OLDPWD|SHLVL|_|TERM|TZ|LANG|LC_.*|NODE_.*|YARN_VERSION|npm_.*|PNPM_.*|INIT_CWD|DEBIAN_FRONTEND)$/;

export class ConfigError extends Error {
  readonly problems: readonly string[];

  constructor(problems: readonly string[]) {
    super(`The configuration is not complete:\n${problems.map((one) => `  ${one}`).join('\n')}`);
    this.name = 'ConfigError';
    this.problems = problems;
  }
}

/** The variables of one program. An unknown one is noted among the problems, and a missing one ends it here. */
export function readVariables<Shape extends z.ZodRawShape>(
  schema: z.ZodObject<Shape>,
  environment: Readonly<Record<string, string | undefined>>,
  problems: string[],
): z.output<z.ZodObject<Shape>> {
  for (const name of Object.keys(environment)) {
    if (!Object.hasOwn(schema.shape, name) && !ofMachine.test(name)) {
      problems.push(`${name}: the broker has no such variable`);
    }
  }
  const parsed = schema.safeParse(environment);
  if (parsed.success) return parsed.data;
  for (const { path: at, message } of parsed.error.issues) {
    const name = String(at[0]);
    problems.push(`${name}: ${environment[name] === undefined ? 'missing' : message}`);
  }
  throw new ConfigError(problems);
}

export interface BrokerConfig {
  readonly origin: string;
  readonly release: string;
  readonly level: Level;
  readonly sessions_most: number;
  readonly identity: KeyPair;
  readonly sealing: KeyPair;
  readonly pass_keys: readonly PinnedPassKey[];
  readonly files_host: string;
  readonly profiles: string;
  readonly work: string;
  readonly chromium: string;
  readonly port: number;
}

export function readBrokerConfig(
  environment: Readonly<Record<string, string | undefined>>,
  readFile: (path: string) => string = (file) => readFileSync(file, 'utf8'),
): BrokerConfig {
  const problems: string[] = [];
  const data = readVariables(variables, environment, problems);
  function keyFrom(name: 'BROKER_IDENTITY_KEY_FILE' | 'BROKER_SEALING_KEY_FILE'): KeyPair {
    const none: KeyPair = { private_key: new Uint8Array(), public_key: new Uint8Array() };
    let text: string;
    try {
      text = readFile(data[name]).trim();
    } catch {
      problems.push(`${name}: the file ${data[name]} cannot be read`);
      return none;
    }
    const private_key = Buffer.from(text, 'base64');
    if (private_key.length !== 32) {
      problems.push(`${name}: the file ${data[name]} has to hold 32 bytes in base64`);
      return none;
    }
    const curve = name === 'BROKER_IDENTITY_KEY_FILE' ? 'ed25519' : 'x25519';
    return { private_key, public_key: publicHalf(curve, private_key) };
  }
  const identity = keyFrom('BROKER_IDENTITY_KEY_FILE');
  const sealing = keyFrom('BROKER_SEALING_KEY_FILE');
  if (problems.length > 0) throw new ConfigError(problems);
  return {
    origin: data.RUNNER_ORIGIN,
    release: data.RELEASE,
    level: data.LOG_LEVEL,
    sessions_most: data.BROKER_MAX_SESSIONS,
    identity,
    sealing,
    // Its name comes with the welcome. The key itself is what counts.
    pass_keys: data.BROKER_PASS_KEYS.map((public_key) => ({ id: '', public_key })),
    files_host: data.BROKER_FILES_HOST,
    profiles: data.BROKER_PROFILES_DIR,
    work: data.BROKER_WORK_DIR,
    chromium: data.BROKER_CHROMIUM,
    port: data.PORT,
  };
}
