/** The job kinds of the manifest that have no file yet. */
import { jobs } from '@superseo/api-contract/manifest/jobs';
import { builtKinds } from '../src/registry.ts';

export const unbuiltFile = new URL('../src/jobs/unbuilt.generated.json', import.meta.url);

export function findUnbuilt(): string[] {
  const built = new Set<string>(builtKinds());
  return jobs.map(({ key }) => key).filter((key) => !built.has(key));
}

/** The JSON as the formatter writes it. */
export function renderUnbuilt(kinds: readonly string[]): string {
  const flat = `[${kinds.map((kind) => `"${kind}"`).join(', ')}]`;
  return flat.length <= 110 ? `${flat}\n` : `[\n${kinds.map((kind) => `  "${kind}"`).join(',\n')}\n]\n`;
}
