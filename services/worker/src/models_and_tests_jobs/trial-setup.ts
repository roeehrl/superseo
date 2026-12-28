/**
 * Whether this platform runs trials, from its variables. The composition root gives the answer to the jobs as the
 * part `trials`. Chapter 10 section 5.6, chapter 25 section 5.
 */
import type { Clock } from '@superseo/api-contract/primitives';
import { z } from 'zod';
import type { JobContext } from '../context.ts';
import { createDockerTrials } from './trial-docker.ts';
import type { TrialMachine } from './trial-machine.ts';

/** The variables, for the configuration of the worker. */
export const trialVariables = {
  /**
   * The container engine that trials run on, as `DOCKER_HOST` names one, or `off`. Who reaches an engine can do
   * anything on its machine, so it is an engine of the trials alone and never the one that runs this platform.
   */
  TRIALS_ENGINE: z
    .union([z.literal('off'), z.string().regex(/^(?:unix:\/\/\/\S+|tcp:\/\/[^\s/]+)$/)], {
      error: 'off, unix:///a/socket or tcp://a-host:2375',
    })
    .default('off'),
  /** The name of the container of the worker on that engine. Left out: the worker runs on the engine's own host. */
  TRIALS_CONTAINER: z.string().min(1).optional(),
  /** The keys of the coding agents: `{"anthropic":"...","openai":"..."}`. They are of the trials alone. */
  TRIAL_KEYS_FILE: z.string().startsWith('/', { error: 'The full path of a file' }).optional(),
} as const;

const keysSchema = z
  .strictObject({ anthropic: z.string().min(1).optional(), openai: z.string().min(1).optional() })
  .refine((keys) => Object.keys(keys).length > 0);

export interface TrialSetup {
  readonly engine: string;
  readonly container: string | null;
  /** The text of the file of the keys. Null: no file is named. */
  readonly keys: string | null;
  readonly clock: Clock;
  /** Reaches the public internet alone. */
  readonly outside: typeof fetch;
  readonly log: JobContext['log'];
}

/** The machine, or undefined where trials are switched off. It throws where they are on and could not run. */
export function createTrials({ engine, keys, log, ...rest }: TrialSetup): TrialMachine | undefined {
  if (engine === 'off') {
    log.warn({ variable: 'TRIALS_ENGINE' }, 'The trials of coding agents are off, so none is run');
    return undefined;
  }
  let given: unknown;
  try {
    given = JSON.parse(keys ?? '');
  } catch {
    // Said below, without the text, which may be a key.
  }
  const read = keysSchema.safeParse(given);
  if (!read.success) {
    throw new Error(
      'TRIAL_KEYS_FILE: a file with {"anthropic":"...","openai":"..."}, at least one of the two',
    );
  }
  const own = Object.fromEntries(Object.entries(read.data).filter(([, key]) => key !== undefined));
  log.info({ keys_of: Object.keys(own) }, 'The trials of coding agents are on');
  return createDockerTrials({ ...rest, docker: engine, keys: own });
}
