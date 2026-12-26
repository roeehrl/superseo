/** What is left to build, read from the text of the files, so that a file in the middle of an edit counts. */
import { globSync, readFileSync } from 'node:fs';
import { otherRoutes } from '@superseo/api-contract/ops';
import { adminOperations, mainOperations } from '@superseo/api-contract/registry';
import { builtIn, missingPorts, pluginFiles } from '../src/wiring/load.ts';

export interface UnbuiltList {
  main: string[];
  admin: string[];
  /** The ports of src/wiring/define.ts with no src/<folder>/port.ts. */
  ports: string[];
  /** The entries of `otherRoutes` that no plugin names. */
  other_routes: string[];
}

export const unbuiltFile = new URL('../src/routes/unbuilt.generated.json', import.meta.url);
const source = new URL('../src/', import.meta.url);

function marked(server: 'main' | 'admin', registry: readonly { name: string }[]): string[] {
  const folder = new URL(`routes/${server}/`, source);
  const text = globSync('**/*.ts', { cwd: folder.pathname })
    .map((name) => readFileSync(new URL(name, folder), 'utf8'))
    .join('\n');
  const found = new Set(
    [...text.matchAll(/['"]([a-z_]+\.[a-z_]+)['"]:\s*unbuilt\b/g)].map((match) => match[1]),
  );
  return registry.map((entry) => entry.name).filter((name) => found.has(name));
}

export function findUnbuilt(): UnbuiltList {
  const plugins = pluginFiles()
    .map((name) => /routes:\s*\[([^\]]*)\]/.exec(readFileSync(new URL(name, source), 'utf8'))?.[1] ?? '')
    .join(',');
  return {
    main: marked('main', mainOperations),
    admin: marked('admin', adminOperations),
    ports: missingPorts().map(({ port }) => port),
    other_routes: otherRoutes
      .map((route) => route.key)
      .filter((key) => !builtIn.includes(key) && !new RegExp(`['"]${key}['"]`).test(plugins)),
  };
}

/** The JSON as the formatter writes it: a list on one line when it fits. */
export function renderUnbuilt(list: UnbuiltList): string {
  const lines = Object.entries(list).map(([key, names]: [string, string[]]) => {
    const flat = `  "${key}": [${names.map((name) => `"${name}"`).join(', ')}]`;
    if (flat.length + 1 <= 110) return flat;
    return `  "${key}": [\n${names.map((name) => `    "${name}"`).join(',\n')}\n  ]`;
  });
  return `{\n${lines.join(',\n')}\n}\n`;
}
