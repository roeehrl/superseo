// @vitest-environment node
/** The routes and the registry. The scripts of both apps run it in Node, and so does this test. */
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const root = fileURLToPath(new URL('../../../', `file://${__filename}`));
const run = (app: string, ...args: string[]) =>
  execFileSync(process.execPath, [`${root}apps/${app}/scripts/generate.ts`, ...args], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });

describe.each(['app', 'admin'])('the generated files of %s', (app) => {
  it('are current', () => {
    expect(() => run(app, '--check')).not.toThrow();
  });
});

const ask = (code: string) =>
  JSON.parse(
    execFileSync(process.execPath, ['--input-type=module', '-e', code], {
      cwd: `${root}apps/app`,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    }),
  );

describe('the generator', () => {
  const found = ask(`
    import { routeFile, renderApp } from '@superseo/screens/generate';
    import { source } from './scripts/generate.ts';
    import { source as admin } from '../admin/scripts/generate.ts';
    const files = renderApp(source);
    const patterns = [...new Set(source.screens.flatMap(({ addresses }) => addresses))];
    const list = [...(files instanceof Map ? files.keys() : Object.keys(files))];
    const text = JSON.stringify(files instanceof Map ? [...files] : files);
    const { screens } = source;
    console.log(JSON.stringify({
      missing: patterns.filter((one) => !list.includes(routeFile(one, patterns))),
      names: screens.map(({ name }) => name),
      admin_names: admin.screens.filter(({ name }) => !screens.some((one) => one.name === name))
        .map(({ name }) => name).filter((name) => text.includes('"' + name + '"')),
      admin_params: admin.screens.flatMap(({ addresses }) => addresses).filter((one) => one.includes(':')),
    }));
  `) as { missing: string[]; names: string[]; admin_names: string[]; admin_params: string[] };

  it('writes a route for each address', () => {
    expect(found.missing).toEqual([]);
    expect(found.names).toContain('SignIn');
  });
  it('names no screen of the admin app in the main app', () => {
    expect(found.admin_names).toEqual([]);
  });
  it('writes the parameters of the admin app as the router reads them', () => {
    expect(found.admin_params).toEqual([]);
  });
});
