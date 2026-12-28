/**
 * The table-to-shape map: every table of the database with its shape. Chapter 26 section 5.
 *
 * Each migration that makes a table has a file beside it in tenancy/, with the same name, and this map is
 * all of them together. A table that is missing here, or whose policies are not those of its shape, fails
 * test/tenancy.test.ts.
 */
import { readdirSync } from 'node:fs';
import { isSelected, onlyFromEnvironment } from './src/migrate.ts';
import { mergeTenancy, type TenancyMap, type TenancyPart } from './src/tenancy.ts';

const directory = new URL('./tenancy/', import.meta.url);

export async function loadTenancyMap(only = onlyFromEnvironment()): Promise<TenancyMap> {
  const names = readdirSync(directory)
    .filter((file) => file.endsWith('.ts'))
    .map((file) => file.slice(0, -'.ts'.length))
    .filter((name) => isSelected(name, only))
    .sort();
  const parts = await Promise.all(
    names.map(async (name) => {
      const module: { default: TenancyPart } = await import(new URL(`${name}.ts`, directory).href);
      return [name, module.default] as const;
    }),
  );
  return mergeTenancy(parts);
}
