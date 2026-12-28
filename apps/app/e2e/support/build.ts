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
  ...[
    'app',
    'src',
    'public',
    'entry.ts',
    'app.config.ts',
    'metro.config.js',
    'package.json',
    'tsconfig.json',
  ].map((path) => `apps/${name}/${path}`),
  // The `exports` of a package say which file an import means, and so do the paths and conditions of a tsconfig.
  ...['api-client', 'api-contract', 'browser-protocol', 'i18n', 'screens', 'sealing', 'ui'].flatMap((path) =>
    ['src', 'package.json', 'tsconfig.json'].map((part) => `packages/${path}/${part}`),
  ),
  'packages/ui/fonts',
  'scripts/dev-web-metro.js',
  'scripts/dev-web.sh',
  'tsconfig.base.json',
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

/**
 * When the export that made the build began, which scripts/dev-web.sh leaves beside it. The time of a file of the
 * build is that of its end, and what was saved in between may be in it or not. Null: there is no whole build.
 */
export function readAt(folder: string): number | null {
  if (!existsSync(join(folder, 'web/index.html'))) return null;
  return statSync(join(folder, 'web.read-at'), { throwIfNoEntry: false })?.mtimeMs ?? null;
}

export function isCurrent(name: AppName, began: number, from = root): boolean {
  return sources(name).every((path) => newest(join(from, path)) < began);
}

export function prepareBuilds(names: readonly AppName[]): void {
  for (const name of names) {
    const folder = join(root, `apps/${name}/dist`);
    if (process.env.E2E_BUILD === 'keep') {
      if (!existsSync(join(folder, 'web/index.html')))
        throw new Error(`E2E_BUILD=keep, and there is no build of ${name}`);
      continue;
    }
    const began = readAt(folder);
    if (began !== null && isCurrent(name, began)) continue;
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
