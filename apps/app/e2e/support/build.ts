/**
 * Sees to it that the web builds are those of the source as it is now. An old build would be tested without a word.
 *
 *   E2E_BUILD=keep   takes the builds that are there, for many runs over one export
 */
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { AppName } from './addresses.ts';

const root = fileURLToPath(new URL('../../../../', import.meta.url));

/** What the bundler reads for an app. */
const sources = (name: AppName): string[] => [
  ...['app', 'src', 'public', 'entry.ts', 'app.config.ts', 'metro.config.js', 'package.json'].map(
    (path) => `apps/${name}/${path}`,
  ),
  ...['api-client', 'api-contract', 'browser-protocol', 'i18n', 'screens', 'sealing', 'ui'].map(
    (path) => `packages/${path}/src`,
  ),
  'packages/ui/fonts',
  'scripts/dev-web-metro.js',
  'pnpm-lock.yaml',
];
/** The fonts are copied at each export, and a test is in no build. */
const isRead = (path: string): boolean =>
  !/\/public\/fonts(?:\/|$)|\/node_modules(?:\/|$)|\.test\.tsx?$|\/test(?:ing)?\//.test(path);

function newest(path: string): number {
  if (!isRead(path)) return 0;
  const found = statSync(path, { throwIfNoEntry: false });
  if (found === undefined) return 0;
  if (!found.isDirectory()) return found.mtimeMs;
  return Math.max(0, ...readdirSync(path).map((name) => newest(join(path, name))));
}

export function prepareBuilds(names: readonly AppName[]): void {
  for (const name of names) {
    const page = join(root, `apps/${name}/dist/web/index.html`);
    if (process.env.E2E_BUILD === 'keep') {
      if (!existsSync(page)) throw new Error(`E2E_BUILD=keep, and there is no build of ${name}`);
      continue;
    }
    const made = statSync(page, { throwIfNoEntry: false })?.mtimeMs ?? 0;
    if (made > 0 && sources(name).every((path) => newest(join(root, path)) < made)) continue;
    run('scripts/dev-web.sh', name, '--export');
  }
}

/** PostgreSQL and Redis. Nothing happens when they are up. */
export const prepareServices = (): void => run('scripts/dev-services.sh');

function run(script: string, ...args: string[]): void {
  const { status, stdout, stderr } = spawnSync('bash', [join(root, script), ...args], { encoding: 'utf8' });
  if (status !== 0)
    throw new Error(`${[script, ...args].join(' ')} failed:\n${`${stdout}${stderr}`.slice(-4000)}`);
}
