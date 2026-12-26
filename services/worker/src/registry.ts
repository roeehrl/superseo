/** Finds the job kinds and the event consumers by where their files stand. Nobody edits a list. */
import { globSync } from 'node:fs';
import { isJobKind, type JobKind, jobs } from '@superseo/api-contract/manifest/jobs';
import type { AnyJob, ConsumerFactory } from './define.ts';

const source = new URL('./', import.meta.url);

const files = (pattern: string): string[] =>
  globSync(pattern, { cwd: source.pathname })
    .map((name) => name.replaceAll('\\', '/'))
    .filter((name) => !name.endsWith('.test.ts'))
    .sort();

/** The kinds that have a file, read from its name alone. */
export function builtKinds(): JobKind[] {
  return files('jobs/*.ts').map((file) => {
    const kind = file.slice('jobs/'.length, -'.ts'.length);
    if (!isJobKind(kind)) throw new Error(`services/worker/src/${file} is no job kind of the manifest`);
    return kind;
  });
}

export async function loadJobs(): Promise<ReadonlyMap<JobKind, AnyJob>> {
  const found = new Map<JobKind, AnyJob>();
  for (const kind of builtKinds()) {
    const { default: definition } = (await import(new URL(`jobs/${kind}.ts`, source).href)) as {
      default: AnyJob;
    };
    if (definition?.kind !== kind) {
      throw new Error(`services/worker/src/jobs/${kind}.ts defines ${definition?.kind ?? 'no job'}`);
    }
    found.set(kind, definition);
  }
  return found;
}

/** The kinds of the manifest that a worker with these definitions cannot run. */
export const missingKinds = (definitions: ReadonlyMap<JobKind, AnyJob>): JobKind[] =>
  jobs.map(({ key }) => key).filter((kind) => !definitions.has(kind));

export async function loadConsumers(): Promise<ConsumerFactory[]> {
  return Promise.all(
    files('**/consumer.ts').map(async (file) => {
      const module = (await import(new URL(file, source).href)) as { default?: ConsumerFactory };
      if (module.default === undefined) throw new Error(`services/worker/src/${file} has no default export`);
      return module.default;
    }),
  );
}
