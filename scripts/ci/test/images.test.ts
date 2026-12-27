/**
 * scripts/ci/images.sh pushes to private packages alone, since the images and their cached layers hold code that is not public.
 * Docker and curl are stand-ins here, and the registry is a folder: a package is a file in it that says who can read it.
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { git, lines, root } from '../common.ts';

const packages = ['app', 'broker', 'web', 'unchecked/app', 'unchecked/broker', 'unchecked/web', 'runner'];
const REGISTRY = 'ghcr.io/Someone/thing';
let folder = '';
const at = (name: string) => join(folder, 'registry', name.replaceAll('/', '%'));

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'superseo-images-'));
  mkdirSync(join(folder, 'registry'));
  mkdirSync(join(folder, 'bin'));
  const program = (name: string, text: string) =>
    writeFileSync(join(folder, 'bin', name), `#!/usr/bin/env bash\n${text}`, { mode: 0o755 });
  // NEW is what the first push makes of a package: public, where a workflow of a public repository does it.
  program(
    'docker',
    `set -eu
of() { local name="\${1#ghcr.io/someone/thing/}"; echo "$FOLDER/registry/\${name//\\//%}"; }
case "$*" in
  'buildx imagetools inspect '*'--format'*) echo "$DIGEST"; exit 0 ;;
  'buildx imagetools inspect '*)
    file="$(of "\${4%%[:@]*}")"
    [ -f "$file" ] && grep -q "tag \${4##*[:@]}\\$" "$file" || { echo "ERROR: $4: not found" >&2; exit 1; } ;;
  *)
    while [ "$#" -gt 0 ]; do
      case "$1" in
        --tag) target="$2" ;;
        --metadata-file) echo "{\\"containerimage.digest\\":\\"$DIGEST\\"}" >"$2" ;;
        --cache-to) target="\${2#*ref=}"; target="\${target%%,*}" ;;
      esac
      shift
    done
    file="$(of "\${target%%:*}")"
    [ -f "$file" ] || echo "$NEW" >"$file"
    echo "tag \${target##*:}" >>"$file" ;;
esac
`,
  );
  // The files of a commit have nothing to do with it, and are many.
  const real = execFileSync('sh', ['-c', 'command -v git'], { encoding: 'utf8' }).trim();
  program('git', `case " $* " in *' archive '*) tar -cf - -T /dev/null ;; *) exec '${real}' "$@" ;; esac\n`);
  program(
    'curl',
    `all="$*"
name="$FOLDER/registry/$(sed 's/:pull$//; s,/,%,g' <<<"\${all##*:someone/thing/}")"
if grep -qx public "$name" 2>/dev/null; then printf 200; else printf 403; fi
`,
  );
});
afterEach(() => rmSync(folder, { recursive: true, force: true }));

const DIGEST = `sha256:${'a'.repeat(64)}`;
const run = (script: string, args: string[], env: Record<string, string> = {}) =>
  spawnSync('bash', [script, ...args], {
    cwd: root,
    encoding: 'utf8',
    env: {
      PATH: `${join(folder, 'bin')}:${process.env.PATH}`,
      HOME: folder,
      TMPDIR: folder,
      FOLDER: folder,
      REGISTRY,
      DIGEST,
      NEW: 'public',
      ...env,
    },
  });
const images = (args: string[], env?: Record<string, string>) => run('scripts/ci/images.sh', args, env);
const commit = git('rev-parse', 'HEAD').trim();
const build = () => images(['build', commit], { BUILD_CACHE: 'registry' });
const there = () => readdirSync(join(folder, 'registry')).sort();
/** As the owner makes them. */
const make = () => images(['private'], { NEW: 'private' });

describe('a build', () => {
  test('pushes nothing, no cached layer either, to a package that was not made by hand before', () => {
    const { status, stderr } = build();
    expect(status).not.toBe(0);
    expect(stderr).toContain('was not created as a private one');
    expect(there()).toEqual([]);
  });
  test('pushes to the packages that were', () => {
    expect(make().status).toBe(0);
    expect(there()).toEqual(packages.map((name) => name.replaceAll('/', '%')).sort());
    const { status, stdout } = build();
    expect(status).toBe(0);
    expect(lines(stdout)).toEqual(['APP', 'BROKER', 'WEB'].map((name) => `${name}_DIGEST=${DIGEST}`));
    for (const name of packages.filter((one) => one.startsWith('unchecked/'))) {
      expect(lines(readFileSync(at(name), 'utf8'))).toEqual([
        'private',
        'tag private',
        'tag cache',
        `tag ${commit}`,
      ]);
    }
  });
  test.each(packages.slice(0, 6))('pushes nothing while one is missing or public: %s', (name) => {
    make();
    const before = readFileSync(at('unchecked/web'), 'utf8');
    writeFileSync(at(name), 'public\ntag private\n');
    const { status, stderr } = build();
    expect(status).not.toBe(0);
    // GitHub has no way back from public, so nobody is sent to look for one.
    expect(stderr).toContain('cannot make it private again. Delete it now');
    expect(stderr).not.toContain('Change visibility');
    rmSync(at(name));
    expect(build().status).not.toBe(0);
    if (name !== 'unchecked/web') expect(readFileSync(at('unchecked/web'), 'utf8')).toBe(before);
  });
});

test('nothing is published to a package that is gone, or public, since the build', () => {
  make();
  build();
  const digests = { APP_DIGEST: DIGEST, BROKER_DIGEST: DIGEST, WEB_DIGEST: DIGEST };
  rmSync(at('web'));
  expect(images(['publish', commit], digests).stderr).toContain('was not created as a private one');
  expect(there()).not.toContain('web');
});

test('the runner goes to a package of the same kind', () => {
  const release = () => run('scripts/ci/runner-image.sh', ['1.0.0', commit]);
  expect(release().status).not.toBe(0);
  expect(there()).toEqual([]);
  make();
  expect(release().status).toBe(0);
  expect(readFileSync(at('runner'), 'utf8')).toBe('private\ntag private\ntag 1.0.0\n');
});

describe('making the packages', () => {
  test('is not for a workflow', () => {
    expect(images(['private'], { GITHUB_ACTIONS: 'true' }).status).not.toBe(0);
    expect(there()).toEqual([]);
  });
  test('stops at the first that turns out to be public, with nothing in it', () => {
    const { status, stderr } = images(['private']);
    expect(status).not.toBe(0);
    expect(stderr).toContain('Everybody can read the package ghcr.io/someone/thing/app');
    expect(there()).toEqual(['app']);
  });
});

test('no workflow signs in to the registry as the repository, which is public and has forks', () => {
  for (const name of readdirSync(`${root}.github/workflows`)) {
    const text = readFileSync(`${root}.github/workflows/${name}`, 'utf8');
    expect(text, name).not.toMatch(/^\s+packages: (read|write)$/m);
    expect(text, name).not.toMatch(/password: \$\{\{ (github\.token|secrets\.GITHUB_TOKEN) \}\}/);
  }
  // This label would join a package to the repository and give the repository, and so its forks, the right to read it.
  for (const name of git('ls-files', '*Dockerfile', 'scripts/**.sh', 'scripts/*.sh').trim().split('\n')) {
    expect(readFileSync(`${root}${name}`, 'utf8'), name).not.toContain('opencontainers.image.source');
  }
});

test('refuses non-GHCR registries unless ALLOW_NON_GHCR_PRIVATE_REGISTRY=1 is set', () => {
  const denied = images(['build', commit], { REGISTRY: 'registry.example/team/superseo' });
  expect(denied.status).not.toBe(0);
  expect(denied.stderr).toContain('ALLOW_NON_GHCR_PRIVATE_REGISTRY=1');
  expect(denied.stderr).toContain('non-GHCR registry');
});
