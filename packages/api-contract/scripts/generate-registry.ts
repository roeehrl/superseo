/**
 * Writes src/registry/main.generated.ts and src/registry/admin.generated.ts from docs/design/catalog.
 *
 *   pnpm --filter @superseo/api-contract generate
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { type Effect, neverReasons, type OperationEntry, type Release } from '../src/registry/types.ts';

const EFFECTS: Record<string, Effect> = { R: 'READ', W: 'WRITE', D: 'DANGER' };
const RELEASES: Record<string, Release> = { n: 'none', c: 'confirm', p: 'person', s: 'by_state' };

const REGISTRIES = {
  main: {
    catalog: new URL('../../../docs/design/catalog/ops_main.txt', import.meta.url),
    output: new URL('../src/registry/main.generated.ts', import.meta.url),
    roles: { 'Signed in': 'signed_in', Viewer: 'viewer', Member: 'member', Admin: 'admin', Owner: 'owner' },
    roleType: 'MainLowestRole',
  },
  admin: {
    catalog: new URL('../../../docs/design/catalog/ops_admin.txt', import.meta.url),
    output: new URL('../src/registry/admin.generated.ts', import.meta.url),
    roles: { Support: 'support', Scoped: 'scoped', Admin: 'admin', Owner: 'owner' },
    roleType: 'AdminLowestRole',
  },
} as const;
export type RegistryName = keyof typeof REGISTRIES;
export const registryNames = Object.keys(REGISTRIES) as RegistryName[];

interface Group {
  name: string;
  covers: string;
}

/** Reads one catalog file. A malformed line stops it, by the rules of docs/design/catalog/gen20.py. */
export function parseCatalog(
  text: string,
  roles: Readonly<Record<string, string>>,
): { groups: Group[]; operations: OperationEntry<string>[] } {
  const groups: Group[] = [];
  const operations: OperationEntry<string>[] = [];
  const names = new Set<string>();

  for (const line of text.split('\n')) {
    const fail = (why: string): never => {
      throw new Error(`${why}: ${line}`);
    };
    if (line === '' || line.startsWith('# ')) continue;
    if (line.startsWith('## ')) {
      const at = line.indexOf('|');
      if (at < 0) fail('A group with no description');
      groups.push({ name: line.slice(3, at), covers: line.slice(at + 1) });
      continue;
    }
    const fields = line.split('|');
    if (fields.length !== 7) fail('A line has seven fields');
    const [name, effectLetter, releaseLetter, agents, roleText, screen, sentence] = fields as [
      string,
      string,
      string,
      string,
      string,
      string,
      string,
    ];
    const effect = EFFECTS[effectLetter] ?? fail('Unknown effect');
    const release = RELEASES[releaseLetter] ?? fail('Unknown release');
    const role = roles[roleText] ?? fail('Unknown role');
    const [group, verb, ...rest] = name.split('.');
    if (!group || !verb || rest.length > 0) fail('A name is group.verb');
    if (group !== groups.at(-1)?.name) fail('The line is under another group');
    if ((effect === 'DANGER') !== (release !== 'none')) fail('Only a DANGER line has a release');
    if (names.has(name)) fail('The name is used twice');
    names.add(name);

    const base = {
      name,
      group: group as string,
      verb: verb as string,
      effect,
      release,
      role,
      screen,
      sentence,
    };
    if (agents === 'y') {
      operations.push({ ...base, agents: 'yes' });
      continue;
    }
    const [no, neverScreen, why, ...more] = agents.split(':');
    const reason = neverReasons.find((known) => known === why);
    if (no !== 'n' || !neverScreen || !reason || more.length > 0) {
      throw new Error(`Agents is y, or n:Screen:reason with a known reason: ${line}`);
    }
    operations.push({ ...base, agents: 'never', never: { screen: neverScreen, reason } });
  }
  return { groups, operations };
}

/** The text of a generated file, as it should be on disk. */
export function renderRegistry(registry: RegistryName): string {
  const { catalog, roles, roleType } = REGISTRIES[registry];
  const { groups, operations } = parseCatalog(readFileSync(catalog, 'utf8'), roles);
  const entries = (list: readonly object[]) => list.map((entry) => `  ${JSON.stringify(entry)},\n`).join('');
  return `// Generated from docs/design/catalog/ops_${registry}.txt. Do not edit it by hand:
//   pnpm --filter @superseo/api-contract generate
import type { ${roleType}, OperationEntry, OperationGroup } from './types.ts';

export const ${registry}Groups = [
${entries(groups)}] as const satisfies readonly OperationGroup[];

export const ${registry}Operations = [
${entries(operations)}] as const satisfies readonly OperationEntry<${roleType}>[];
`;
}

export function readCommitted(registry: RegistryName): string {
  return readFileSync(REGISTRIES[registry].output, 'utf8');
}

if (import.meta.main) {
  for (const registry of registryNames) {
    writeFileSync(REGISTRIES[registry].output, renderRegistry(registry));
  }
}
