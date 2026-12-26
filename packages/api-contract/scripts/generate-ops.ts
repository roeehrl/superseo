/**
 * Keeps the contract files of src/ops in step with the registry.
 *
 *   pnpm --filter @superseo/api-contract generate:ops
 *
 * It writes src/ops/<main|admin>/index.generated.ts and src/ops/reads.generated.ts, and makes the file of a group that has none, with each
 * operation marked unbuilt. A file that exists is never changed.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import {
  adminGroups,
  adminOperations,
  mainGroups,
  mainOperations,
  type OperationEntry,
} from '../src/registry/index.ts';

export const servers = {
  main: { groups: mainGroups, operations: mainOperations as readonly OperationEntry[] },
  admin: { groups: adminGroups, operations: adminOperations as readonly OperationEntry[] },
} as const;
export type ServerName = keyof typeof servers;
export const serverNames = ['main', 'admin'] as const satisfies readonly ServerName[];

const folder = (server: ServerName) => new URL(`../src/ops/${server}/`, import.meta.url);
const title = (server: ServerName) => (server === 'main' ? 'Main' : 'Admin');

export function renderGroup(server: ServerName, group: string): string {
  const { groups, operations } = servers[server];
  const covers = groups.find((entry) => entry.name === group)?.covers ?? '';
  const names = operations.filter((entry) => entry.group === group).map((entry) => entry.name);
  return `/** \`${group}\` of the ${server} registry: ${covers} */
import { ${server}Contracts, unbuiltContract } from '../contract.ts';

export default ${server}Contracts('${group}', {
${names.map((name) => `  '${name}': unbuiltContract,\n`).join('')}});
`;
}

export function renderIndex(server: ServerName): string {
  const names = servers[server].groups.map((group) => group.name);
  return `// Generated from the registry. Do not edit it by hand:
//   pnpm --filter @superseo/api-contract generate:ops

/** The contracts of every group, as types. */
export interface ${title(server)}Contracts {
${names.map((name) => `  ${name}: typeof import('./${name}.ts')['default'];\n`).join('')}}

/** Loads the contract file of one group, so that nothing else is read with it. */
export const ${server}ContractLoaders: {
  readonly [Group in keyof ${title(server)}Contracts]: () => Promise<{ default: ${title(server)}Contracts[Group] }>;
} = {
${names.map((name) => `  ${name}: () => import('./${name}.ts'),\n`).join('')}};
`;
}

/** The names whose method is GET: all that a client in a browser needs of the registry. */
export function renderReads(): string {
  const list = (server: ServerName) =>
    servers[server].operations
      .filter((entry) => entry.effect === 'READ')
      .map((entry) => `  '${entry.name}',\n`)
      .join('');
  return `// Generated from the registry. Do not edit it by hand:
//   pnpm --filter @superseo/api-contract generate:ops

export const mainReads: ReadonlySet<string> = new Set([
${list('main')}]);

export const adminReads: ReadonlySet<string> = new Set([
${list('admin')}]);
`;
}

export const readsFile = new URL('../src/ops/reads.generated.ts', import.meta.url);

export const readIndex = (server: ServerName): string =>
  readFileSync(new URL('index.generated.ts', folder(server)), 'utf8');

if (import.meta.main) {
  writeFileSync(readsFile, renderReads());
  for (const server of serverNames) {
    writeFileSync(new URL('index.generated.ts', folder(server)), renderIndex(server));
    for (const { name } of servers[server].groups) {
      const file = new URL(`${name}.ts`, folder(server));
      if (!existsSync(file)) writeFileSync(file, renderGroup(server, name));
    }
  }
}
