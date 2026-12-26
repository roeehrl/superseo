/**
 * Keeps src/routes in step with the registry and with the work done.
 *
 *   pnpm --filter @superseo/api generate
 *
 * It writes src/routes/<main|admin>/index.generated.ts, makes the route file of a group that has none, with
 * each operation marked unbuilt, and writes src/routes/unbuilt.generated.json from the text of the route
 * files. It never changes a route file that exists.
 */
import { existsSync, writeFileSync } from 'node:fs';
import { adminGroups, adminOperations, mainGroups, mainOperations } from '@superseo/api-contract/registry';
import { findUnbuilt, renderUnbuilt, unbuiltFile } from './unbuilt.ts';

const servers = [
  { server: 'main', groups: mainGroups, operations: mainOperations },
  { server: 'admin', groups: adminGroups, operations: adminOperations },
] as const;

export function renderIndex(server: 'main' | 'admin', groups: readonly { name: string }[]): string {
  return `// Generated from the registry. Do not edit it by hand:
//   pnpm --filter @superseo/api generate
import type { GroupLoaders } from '../../pipeline/routes.ts';

export const ${server}RouteLoaders: GroupLoaders = {
${groups.map(({ name }) => `  ${name}: () => import('./${name}.ts'),\n`).join('')}};
`;
}

export function renderGroup(server: 'main' | 'admin', group: string, names: readonly string[]): string {
  return `import contracts from '@superseo/api-contract/ops/${server}/${group}';
import { ${server}Routes, unbuilt } from '../../declare.ts';

export default ${server}Routes(contracts, {
${names.map((name) => `  '${name}': unbuilt,\n`).join('')}});
`;
}

if (import.meta.main) {
  for (const { server, groups, operations } of servers) {
    const folder = new URL(`../src/routes/${server}/`, import.meta.url);
    writeFileSync(new URL('index.generated.ts', folder), renderIndex(server, groups));
    for (const { name } of groups) {
      const file = new URL(`${name}.ts`, folder);
      if (existsSync(file)) continue;
      const names = operations.filter((entry) => entry.group === name).map((entry) => entry.name);
      writeFileSync(file, renderGroup(server, name, names));
    }
  }
  const unbuilt = findUnbuilt();
  writeFileSync(unbuiltFile, renderUnbuilt(unbuilt));
  process.stdout.write(
    `Unbuilt: ${unbuilt.main.length} of ${mainOperations.length} main, ${unbuilt.admin.length} of ${adminOperations.length} admin, ` +
      `${unbuilt.ports.length} ports, ${unbuilt.other_routes.length} other routes\n`,
  );
}
