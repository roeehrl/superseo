/** Finds the adapters: every folder of src/providers whose index.ts has a connector as its default export. */
import { existsSync, readdirSync } from 'node:fs';
import { type Connector, connectorProblems } from './adapter.ts';

const providersFolder = new URL('../providers/', import.meta.url);

export async function loadConnectors(folder: URL = providersFolder): Promise<Connector[]> {
  if (!existsSync(folder)) return [];
  const names = readdirSync(folder, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && existsSync(new URL(`${entry.name}/index.ts`, folder)))
    .map((entry) => entry.name)
    .sort();
  return Promise.all(
    names.map(async (name) => {
      const { default: connector } = (await import(new URL(`${name}/index.ts`, folder).href)) as {
        default?: Connector;
      };
      if (connector?.provider !== name) {
        throw new Error(
          `providers/${name}/index.ts does not have the connector ${name} as its default export`,
        );
      }
      const [problem] = connectorProblems(connector);
      if (problem !== undefined) throw new Error(`The connector ${name}: ${problem}`);
      return connector;
    }),
  );
}
