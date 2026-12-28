// @vitest-environment node
/** What the end-to-end tests take for a current build, and how the two apps are configured. */
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import admin from '../../admin/app.config.ts';
import main from '../app.config.ts';
import { isCurrent, readAt } from '../e2e/support/build.ts';

const folders: string[] = [];
const folder = () => {
  const made = mkdtempSync(join(tmpdir(), 'superseo-build-'));
  folders.push(made);
  return made;
};
/** A file whose last change was so many seconds after a moment. */
function put(root: string, path: string, seconds: number): void {
  const file = join(root, path);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, '');
  utimesSync(file, seconds, seconds);
}
afterEach(() => {
  for (const one of folders.splice(0)) rmSync(one, { recursive: true });
});

describe('a build', () => {
  it('is as old as the start of its export, and none without it', () => {
    const dist = folder();
    expect(readAt(dist)).toBeNull();
    put(dist, 'web/index.html', 900);
    expect(readAt(dist)).toBeNull();
    put(dist, 'web.read-at', 100);
    expect(readAt(dist)).toBe(100_000);
  });

  it.each([
    'apps/app/src/screens/a.tsx',
    'apps/app/public/sw.js',
    'packages/screens/src/data/cache.ts',
    'packages/screens/package.json',
    'packages/ui/tsconfig.json',
    'apps/app/tsconfig.json',
    'tsconfig.base.json',
    'scripts/dev-web.sh',
    'pnpm-lock.yaml',
  ])('is old when %s was saved while it was made', (path) => {
    const root = folder();
    put(root, path, 99);
    expect(isCurrent('app', 100_000, root)).toBe(true);
    put(root, path, 101);
    expect(isCurrent('app', 100_000, root)).toBe(false);
  });

  it('does not grow old by a test, the copied fonts or the other app', () => {
    const root = folder();
    for (const path of [
      'apps/app/src/screens/a.test.tsx',
      'apps/app/public/fonts/fonts.css',
      'apps/admin/src/gui/screens.ts',
    ])
      put(root, path, 101);
    expect(isCurrent('app', 100_000, root)).toBe(true);
  });
});

it.each([
  ['main', main],
  ['admin', admin],
])('the %s app has no page that lists its addresses', (_, config) => {
  expect(config.plugins).toContainEqual(['expo-router', { sitemap: false }]);
});

it.each(['SUPERSEO_API_ORIGIN', 'SUPERSEO_EXPO_PROJECT_ID'])(
  'the bundler keeps nothing of a build that had another %s',
  (name) => {
    const at = fileURLToPath(new URL('../metro.config.js', import.meta.url));
    // Each build is a program of its own, and one program reads the configuration once.
    const versionFor = (value: string) =>
      execFileSync('node', ['-p', `require(${JSON.stringify(at)}).default.cacheVersion`], {
        encoding: 'utf8',
        env: { ...process.env, [name]: value },
      });
    const one = versionFor('https://one.example');
    expect(versionFor('https://two.example')).not.toBe(one);
    expect(versionFor('https://one.example')).toBe(one);
  },
  30_000,
);
