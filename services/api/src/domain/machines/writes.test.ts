/** A state column changes through the machines and in no other way. Chapter 21 section 1. */
import { glob, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';
import { stateMachines } from './registry.ts';

const root = fileURLToPath(new URL('../../../../..', import.meta.url));

it('has no handler, port or job that writes a state by itself', async () => {
  const columns = new Map(stateMachines.map(({ table, state_column }) => [String(table), state_column]));
  const found: string[] = [];
  for await (const path of glob('{services/api/src,packages/agents/src}/**/*.ts', { cwd: root })) {
    if (/\.test\.ts$|\.fixture\.ts$|\/seed\.ts$|\/test\/|\/testing/.test(path)) continue;
    const source = await readFile(`${root}/${path}`, 'utf8');
    for (const { index, 1: table = '' } of source.matchAll(/\.updateTable\('(\w+)'\)/g)) {
      const column = columns.get(table);
      if (column === undefined) continue;
      // What is set stands before the condition.
      const [set = ''] = source.slice(index, index + 2000).split(/\.where\(|\.execute/);
      if (new RegExp(`[{,(]\\s*${column}\\s*[:,}]`).test(set)) {
        found.push(`${path}:${source.slice(0, index).split('\n').length} ${table}.${column}`);
      }
    }
  }
  expect(found).toEqual([]);
});
