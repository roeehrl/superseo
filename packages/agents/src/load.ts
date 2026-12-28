/**
 * Finds the definitions of the agent types: src/types/<type>/index.ts has each as its default export. The worker
 * makes its catalog of them, and the seed writes their first instructions. A program without all of them would
 * start, and fail on the first run of the one that is missing, so it does not start.
 */
import { existsSync, readdirSync } from 'node:fs';
import { agentTypeKeys } from '@superseo/api-contract/manifest/agents';
import type { AnyAgentDefinition } from './define.ts';

const typesFolder = new URL('./types/', import.meta.url);

export async function loadDefinitions(folder: URL = typesFolder): Promise<AnyAgentDefinition[]> {
  const isThere = (name: string) => existsSync(new URL(`${name}/index.ts`, folder));
  const missing = agentTypeKeys.filter((key) => !isThere(key));
  if (missing.length > 0) {
    throw new Error(`The agent types ${missing.join(', ')} have no definition in ${folder.pathname}`);
  }
  const known: readonly string[] = agentTypeKeys;
  const strange = readdirSync(folder, { withFileTypes: true }).find(
    (entry) => entry.isDirectory() && !known.includes(entry.name),
  );
  if (strange !== undefined) throw new Error(`types/${strange.name} is no agent type of the manifest`);
  return Promise.all(
    agentTypeKeys.map(async (key) => {
      const { default: definition } = (await import(new URL(`${key}/index.ts`, folder).href)) as {
        default?: AnyAgentDefinition;
      };
      if (definition?.key !== key) {
        throw new Error(`types/${key}/index.ts does not have the agent type ${key} as its default export`);
      }
      return definition;
    }),
  );
}
