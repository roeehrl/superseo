/**
 * A signed release from the owner's key to the machine: `infra/runner/sign.sh`, the check in the runner, and the
 * updater `infra/runner/superseo-runner` with a Docker that this test plays. Chapter 24 section 11.
 */
import { execFile, spawnSync } from 'node:child_process';
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { promisify } from 'node:util';
import contracts, { signedKeyText } from '@superseo/api-contract/ops/admin/release';
import { isSignedBy, updateResultSchema } from '@superseo/browser-protocol';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  compareReleases,
  ownRelease,
  problemOfRelease,
  readReleaseFile,
  readReleaseKeysIn,
  releaseFile,
} from '../src/runner/release.ts';
import { createSigner, digestOf } from './runner-world.ts';

const run = promisify(execFile);
const infra = resolve(import.meta.dirname, '../../../infra/runner');
const isRoot = process.getuid?.() === 0;
const commit = 'a'.repeat(40);
let root: string;
beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), 'runner-release-'));
});
afterAll(() => rmSync(root, { recursive: true, force: true }));

describe('what a runner takes for a release', () => {
  const signer = createSigner('2027-1');
  const keys = new Map([[signer.id, signer.raw]]);

  it('reads its file to the letter, and knows older from newer', () => {
    const offer = signer.sign('1.2.0', digestOf('a'));
    const text = releaseFile(offer);
    expect(readReleaseFile(text)).toEqual(offer);
    for (const other of [`${text}\n`, text.replace('key ', 'key:'), text.slice(1), '', `${text}extra`]) {
      expect(readReleaseFile(other)).toBeNull();
    }
    const inOrder = ['0.9.9', '1.0.0-rc.2', '1.0.0-rc.10', '1.0.0', '1.0.1', '1.10.0'];
    expect([...inOrder].reverse().sort(compareReleases)).toEqual(inOrder);
    expect(compareReleases('1.0.0', '1.0.0')).toBe(0);
  });

  it('takes nothing that a known key did not sign', () => {
    const good = signer.sign('1.2.0', digestOf('a'));
    expect(problemOfRelease(good, keys)).toBeNull();
    expect(problemOfRelease({ ...good, version: '1.3.0' }, keys)?.text).toContain('does not check');
    expect(problemOfRelease({ ...good, images: { container: digestOf('b') } }, keys)?.text).toContain(
      'check',
    );
    expect(problemOfRelease({ ...good, signature: '' }, keys)?.text).toContain('does not check');
    expect(problemOfRelease({ ...good, images: { vm: digestOf('a') } }, keys)?.text).toContain('no image');
    expect(problemOfRelease({ ...good, images: { container: ':latest' } }, keys)?.text).toContain('no image');
    expect(problemOfRelease({ ...good, signing_key_id: '../x' }, keys)?.text).toContain('does not know');
    expect(problemOfRelease(good, new Map())?.text).toContain('does not know');
  });

  it('does not start as a release that is not its own', () => {
    const folder = join(root, 'own');
    mkdirSync(join(folder, 'keys'), { recursive: true });
    const own = (release: string, digest = digestOf('a')) => ownRelease({ folder, release, digest });
    expect(() => own('1.2.0')).toThrow('cannot be read');
    writeFileSync(join(folder, 'runner.release'), releaseFile(signer.sign('1.2.0', digestOf('a'))));
    expect(() => own('1.2.0')).toThrow('does not know');
    writeFileSync(join(folder, 'keys', `${signer.id}.pem`), signer.pem);
    writeFileSync(join(folder, 'keys', 'README.md'), 'no key');
    expect(own('1.2.0')).toMatchObject({ version: '1.2.0', signature_ok: true, release_key_id: signer.id });
    expect(() => own('1.3.0')).toThrow('the signature is for 1.2.0');
    expect(() => own('1.2.0', digestOf('b'))).toThrow('another image');
    expect(own('development')).toMatchObject({ version: '0.0.0', signature_ok: null });
  });
});

describe('sign.sh', () => {
  it('makes keys, and signs what the platform and a machine take', async () => {
    const at = join(root, 'owner');
    const env = {
      ...process.env,
      SUPERSEO_RELEASE_KEYS: join(at, 'secret'),
      SUPERSEO_RELEASE_PUBLIC_KEYS: join(at, 'keys'),
      SUPERSEO_RELEASE_KEY_PLAIN: 'yes',
    };
    const sign = (args: string[], more = {}) =>
      run('bash', [join(infra, 'sign.sh'), ...args], { env: { ...env, ...more } });
    await sign(['new-key', '2027-1']);
    await expect(sign(['new-key', '2027-1'])).rejects.toThrow('already');
    const out = join(at, 'out');
    const image = digestOf('c');
    await sign([
      ...['sign', '1.4.0', commit, image, '--channel', 'stable', '--notes', 'Says "hello" \\ more'],
      ...['--new-key', '2027-1', '--out', out],
    ]);
    const { input } = contracts.operations['release.runner_publish'];
    const published = input.parse(JSON.parse(readFileSync(join(out, 'publish.json'), 'utf8')));
    expect(published).toMatchObject({
      version: '1.4.0',
      channel: 'stable',
      images: { container: image },
      notes: 'Says "hello" \\ more',
    });
    const keys = readReleaseKeysIn(join(out, 'install', 'keys'));
    expect(Buffer.from(keys.get('2027-1') ?? []).toString('base64')).toBe(published.new_key?.public_key);
    const offer = readReleaseFile(readFileSync(join(out, 'install', 'runner.release'), 'utf8'));
    expect(offer && problemOfRelease(offer, keys)).toBeNull();
    const checked = await sign(['check', join(out, 'runner.release')]);
    expect(checked.stdout).toContain('1.4.0');

    // The next key is vouched for by this one, in the words that the platform checks.
    await sign(['new-key', '2028-1', '--signed-by', '2027-1']);
    await expect(sign(['sign', '1.5.0', commit, image])).rejects.toThrow('Name the key that signs');
    const next = join(at, 'next');
    await sign(['sign', '1.5.0', commit, image, '--new-key', '2028-1', '--out', next], {
      SUPERSEO_RELEASE_KEY: '2028-1',
    });
    const second = input.parse(JSON.parse(readFileSync(join(next, 'publish.json'), 'utf8')));
    const { public_key, signed_by } = second.new_key ?? { public_key: '', signed_by: undefined };
    const text = signedKeyText({ id: '2028-1', public_key });
    expect(isSignedBy(keys.get('2027-1') ?? new Uint8Array(), text, signed_by?.signature ?? '')).toBe(true);

    writeFileSync(
      join(out, 'runner.release'),
      readFileSync(join(out, 'runner.release'), 'utf8').replace('1.4.0', '1.4.1'),
    );
    await expect(sign(['check', join(out, 'runner.release')])).rejects.toThrow('does not check');
    await expect(sign(['sign', '1.4', commit, image])).rejects.toThrow('A version looks like');
  });
});

// It works for root alone, as on a real machine.
describe.runIf(isRoot)('the updater', () => {
  const signer = createSigner('2027-1');
  let home: string;
  let env: NodeJS.ProcessEnv;
  let state: string;

  /** Docker as the updater uses it. Which image is up, which are bad and which cannot be pulled are files. */
  const docker = `#!/usr/bin/env bash
state="$FAKE_DOCKER"
echo "$*" >>"$state/calls"
case "$1" in
  pull) d="\${3##*@}"; [ -d "$state/images/$d" ] || { echo "no such image" >&2; exit 1; } ;;
  create) echo "c-\${2##*@}" ;;
  cp) d="\${3#c-}"; cp -r "$state/images/\${d%%:/opt*}" "$4" ;;
  rm) ;;
  image) ;;
  inspect) d="$(cat "$state/up")"; [ -f "$state/bad/$d" ] && echo "unhealthy 0" || echo "healthy 0" ;;
  compose)
    [ "$2" != version ] || exit 0
    shift; release=''
    while [ $# -gt 0 ]; do
      case "$1" in
        --env-file) case "$2" in *release.env) release="$2" ;; esac; shift 2 ;;
        --project-directory | --file) shift 2 ;;
        *) break ;;
      esac
    done
    [ "$1" != up ] || sed -n 's/^RUNNER_DIGEST=//p' "$release" >"$state/up"
    [ "$1" != ps ] || echo one ;;
esac
`;
  const makeImage = (letter: string) => {
    const folder = join(state, 'images', digestOf(letter));
    mkdirSync(join(folder, 'keys'), { recursive: true });
    for (const name of ['compose.yml', 'seccomp.json', 'superseo-runner'])
      cpSync(join(infra, name), join(folder, name));
    writeFileSync(join(folder, 'keys', `${signer.id}.pem`), signer.pem);
  };
  const runner = (...args: string[]) => {
    const { status, stdout, stderr } = spawnSync(join(home, 'current', 'superseo-runner'), args, {
      env,
      encoding: 'utf8',
    });
    return { status, said: stdout + stderr };
  };
  const offer = (text: string) => writeFileSync(join(home, 'offers', 'next.release'), text);
  const result = () => JSON.parse(readFileSync(join(home, 'results', 'last.json'), 'utf8'));
  const isUp = () => readFileSync(join(state, 'up'), 'utf8').trim();
  const current = () => readlinkSync(join(home, 'current'));

  beforeEach(() => {
    const at = mkdtempSync(join(root, 'machine-'));
    [home, state] = [join(at, 'home'), join(at, 'docker')];
    for (const folder of ['images', 'bad', 'bin', 'units'])
      mkdirSync(join(state, folder), { recursive: true });
    writeFileSync(join(state, 'bin', 'docker'), docker, { mode: 0o755 });
    // The timer is systemd's, and this machine is somebody else's.
    writeFileSync(join(state, 'bin', 'systemctl'), '#!/bin/sh\nexit 0\n', { mode: 0o755 });
    env = {
      PATH: `${join(state, 'bin')}:${process.env.PATH}`,
      FAKE_DOCKER: state,
      SUPERSEO_RUNNER_HOME: home,
      SUPERSEO_RUNNER_LINK: join(at, 'bin', 'superseo-runner'),
      SUPERSEO_RUNNER_UNITS: join(state, 'units'),
      SUPERSEO_RUNNER_HEALTHY_WITHIN: '1',
      SUPERSEO_RUNNER_PULLS_MOST: '2',
    };
    for (const letter of ['a', 'b', 'c', 'd']) makeImage(letter);
    const kit = join(at, 'install');
    mkdirSync(join(kit, 'keys'), { recursive: true });
    cpSync(join(infra, 'superseo-runner'), join(kit, 'superseo-runner'));
    writeFileSync(join(kit, 'keys', `${signer.id}.pem`), signer.pem);
    const install = (origin = 'https://runner.example') =>
      spawnSync(
        'bash',
        [
          ...[join(kit, 'superseo-runner'), 'install', '--origin', origin],
          ...['--repository', 'registry.example/runner'],
        ],
        { env, encoding: 'utf8' },
      );
    // The first release is checked like every other.
    writeFileSync(
      join(kit, 'runner.release'),
      releaseFile(createSigner(signer.id).sign('1.0.0', digestOf('a'))),
    );
    expect(install().stderr).toContain('does not check');
    // Nor does it talk in clear to anything but a name of one container network.
    for (const origin of ['http://runner.example', 'http://10.0.0.5:8080', 'http://[::1]']) {
      expect(install(origin).stderr).toContain('--origin https://');
    }
    expect(install('http://api:8080').stderr).toContain('does not check');
    expect(existsSync(home)).toBe(false);
    writeFileSync(join(kit, 'runner.release'), releaseFile(signer.sign('1.0.0', digestOf('a'))));
    const { status, stderr } = install();
    expect(stderr).toBe('');
    expect(status).toBe(0);
    expect(isUp()).toBe(digestOf('a'));
  });

  it('installs a newer signed release, says so, and keeps the one before', () => {
    expect(runner('tick')).toEqual({ status: 0, said: '' });
    for (const [version, letter] of [
      ['1.1.0', 'b'],
      ['1.2.0', 'c'],
    ] as const) {
      offer(releaseFile(signer.sign(version, digestOf(letter))));
      expect(runner('tick')).toMatchObject({ status: 0 });
      expect(isUp()).toBe(digestOf(letter));
      expect(current()).toBe(`releases/${version}`);
      expect(result()).toMatchObject({ version, stayed: true, back_to: null });
      expect(existsSync(join(home, 'offers', 'next.release'))).toBe(false);
    }
    expect(readdirSync(join(home, 'releases')).sort()).toEqual(['1.1.0', '1.2.0']);
  });

  it('refuses what is not signed, is for another image, or is older', () => {
    const good = signer.sign('1.1.0', digestOf('b'));
    for (const text of [
      releaseFile(createSigner('2027-9').sign('1.1.0', digestOf('b'))),
      releaseFile(createSigner(signer.id).sign('1.1.0', digestOf('b'))),
      releaseFile({ ...good, images: { container: digestOf('c') } }),
      releaseFile({ ...good, signing_key_id: '../keys/2027-1' }),
      releaseFile(signer.sign('0.9.0', digestOf('b'))),
      'anything at all',
      '',
    ]) {
      offer(text);
      expect(runner('tick').status, text).toBe(1);
      expect([isUp(), current()]).toEqual([digestOf('a'), 'releases/1.0.0']);
      expect(existsSync(join(home, 'offers', 'next.release'))).toBe(false);
    }
    // Each is told apart from a try, in a file of its own.
    expect(existsSync(join(home, 'results', 'last.json'))).toBe(false);
    const refused = () => JSON.parse(readFileSync(join(home, 'results', 'refused.json'), 'utf8'));
    for (const [text, reason] of [
      [releaseFile(createSigner('2027-9').sign('1.1.0', digestOf('b'))), 'unknown_key'],
      [releaseFile(createSigner(signer.id).sign('1.1.0', digestOf('b'))), 'bad_signature'],
    ] as const) {
      offer(text);
      runner('tick');
      expect(updateResultSchema.parse(refused())).toMatchObject({ version: '1.1.0', stayed: false, reason });
    }
    // None of them stands in the way of the true release of that version.
    offer(releaseFile(good));
    expect(runner('tick').status).toBe(0);
    expect(isUp()).toBe(digestOf('b'));
    // A link names a file of the machine, which the container may not have read.
    symlinkSync('/etc/hostname', join(home, 'offers', 'next.release'));
    expect(runner('tick')).toEqual({ status: 0, said: '' });
    expect(readFileSync(join(state, 'calls'), 'utf8')).not.toContain(digestOf('c'));
  });

  it('goes back when a release is not healthy, and does not try it again by itself', () => {
    writeFileSync(join(state, 'bad', digestOf('b')), '');
    const text = releaseFile(signer.sign('1.1.0', digestOf('b')));
    offer(text);
    expect(runner('tick')).toMatchObject({ status: 1 });
    expect([isUp(), current()]).toEqual([digestOf('a'), 'releases/1.0.0']);
    expect(result()).toMatchObject({
      version: '1.1.0',
      stayed: false,
      back_to: '1.0.0',
      reason: 'did_not_start',
    });
    rmSync(join(state, 'bad', digestOf('b')));
    offer(text);
    expect(runner('tick').said).toContain('did not stay here before');
    expect(isUp()).toBe(digestOf('a'));
    expect(runner('retry').status).toBe(0);
    offer(text);
    expect(runner('tick').status).toBe(0);
    expect(isUp()).toBe(digestOf('b'));
  });

  it('goes on after the power went in the middle, and waits for an image that is not there', () => {
    offer(releaseFile(signer.sign('1.1.0', digestOf('e'))));
    expect(runner('tick')).toMatchObject({
      status: 0,
      said: expect.stringContaining('could not be fetched'),
    });
    makeImage('e');
    expect(runner('tick').status).toBe(0);
    expect(isUp()).toBe(digestOf('e'));

    offer(releaseFile(signer.sign('1.2.0', digestOf('f'))));
    runner('tick');
    expect(runner('tick').status).toBe(2);
    expect(result()).toMatchObject({
      version: '1.2.0',
      stayed: false,
      back_to: '1.1.0',
      reason: 'not_fetched',
    });

    writeFileSync(join(home, 'updating'), '1.1.0 1.0.0 1800000000\n');
    writeFileSync(join(state, 'bad', digestOf('a')), '');
    expect(runner('tick').status).toBe(1);
    expect(current()).toBe('releases/1.1.0');
    expect(existsSync(join(home, 'updating'))).toBe(false);
  });

  it('keeps the list of sites, and goes without a trace', () => {
    expect(runner('sites', 'add', 'Forum.example')).toEqual({ status: 0, said: 'forum.example\n' });
    expect(runner('sites', 'add', '*.other.example').said).toBe('forum.example\n*.other.example\n');
    expect(runner('sites', 'add', 'forum.example').said).toBe('*.other.example\nforum.example\n');
    expect(runner('sites', 'add', 'https://forum.example/x').status).toBe(1);
    expect(runner('sites', 'remove', '*.other.example').said).toBe('forum.example\n');
    expect(readFileSync(join(home, 'config', 'sites.txt'), 'utf8')).toMatch(/^# The sites/);
    expect(runner('nonsense').status).toBe(2);
    expect(runner('remove', '--yes').status).toBe(0);
    expect(existsSync(home)).toBe(false);
  });
});
