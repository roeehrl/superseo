/** scripts/private-packages.sh, as an install and a build of an image source it. */
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { root } from '../common.ts';

let folder = '';
let key = '';
beforeAll(() => {
  folder = mkdtempSync(join(tmpdir(), 'superseo-private-packages-'));
  execFileSync('ssh-keygen', ['-q', '-t', 'ed25519', '-N', '', '-C', '', '-f', join(folder, 'key')]);
  key = execFileSync('cat', [join(folder, 'key')], { encoding: 'utf8' });
});
afterAll(() => rmSync(folder, { recursive: true, force: true }));

/** What the shell says that sourced it, with an environment of its own. */
const source = (commands: string, env: Record<string, string> = {}, shell = 'sh') => {
  const { stdout, stderr, status } = spawnSync(
    shell,
    ['-c', `. scripts/private-packages.sh && { ${commands}; }`],
    {
      cwd: root,
      encoding: 'utf8',
      env: { PATH: process.env.PATH, HOME: folder, TMPDIR: folder, ...env },
    },
  );
  return { said: stdout.trim(), warned: stderr, status };
};

describe.each(['sh', 'bash'])('the right to read a private package, in %s', (shell) => {
  // Its ssh reads the key that the folder has, which is the public half that belongs to it.
  const show = `
    dir="$private_packages_dir"; ls -l "$dir/key" | cut -c1-10; ssh-keygen -y -f "$dir/key"; ssh-keygen -lf "$dir/known_hosts"
    echo "$GIT_SSH_COMMAND"; env | grep -c "PRIVATE KEY\\|^NIMERPAY" || true; echo "$dir"`;

  test('is the key that was given, readable by nobody else, and gone at the end', () => {
    const windows = key.trimEnd().replaceAll('\n', '\r\n');
    writeFileSync(join(folder, 'windows'), windows);
    const given: Record<string, string>[] = [
      { NIMERPAY_REPOSITORY_KEY: key },
      { NIMERPAY_REPOSITORY_KEY: windows },
      { NIMERPAY_REPOSITORY_KEY_FILE: join(folder, 'windows') },
    ];
    for (const env of given) {
      const { said, warned, status } = source(show, env, shell);
      const [mode, half, host, command, seen, dir = ''] = said.split('\n');
      expect(warned).toBe('');
      expect(status).toBe(0);
      expect(mode).toBe('-rw-------');
      expect(execFileSync('cat', [join(folder, 'key.pub')], { encoding: 'utf8' })).toContain(String(half));
      // As GitHub publishes it.
      expect(host).toContain('SHA256:+DiY3wvvV6TuJJhbpZisF/zLDA0zPMSvHdkr4UvCOqU github.com');
      expect(command).toContain('StrictHostKeyChecking=yes');
      expect(command).toContain('IdentitiesOnly=yes');
      // No program that an install starts has the key in its environment.
      expect(seen).toBe('0');
      expect(dir).toMatch(/^\//);
      expect(spawnSync('ls', [dir]).status).not.toBe(0);
    }
  });
  test('is gone after an install that failed too, and what was missing is said', () => {
    const { said, warned, status } = source(
      'echo "$private_packages_dir"; exit 7',
      { NIMERPAY_REPOSITORY_KEY: key },
      shell,
    );
    expect(status).toBe(7);
    expect(spawnSync('ls', [said]).status).not.toBe(0);
    expect(warned).toContain('a pull request from a fork does not get');
    expect(warned).not.toContain('PRIVATE KEY');
  });
  test('is refused where it is no private key, before anything is asked', () => {
    const wrong: Record<string, string>[] = [
      { NIMERPAY_REPOSITORY_KEY: 'ssh-ed25519 AAAA the wrong half' },
      { NIMERPAY_REPOSITORY_KEY_FILE: join(folder, 'missing') },
    ];
    for (const env of wrong) {
      const { said, warned, status } = source('echo went on', env, shell);
      expect(status).not.toBe(0);
      expect(said).toBe('');
      expect(warned).toContain('is not the private half of a key');
    }
  });
  test('is the sign-in of git over HTTPS without one, for that command alone', () => {
    const address = 'git ls-remote --get-url git@github.com:a/b.git';
    expect(source(address, {}, shell).said).toBe('https://github.com/a/b.git');
    // Whoever has an ssh key of their own keeps it, and so does whoever has settings of their own there.
    expect(source(address, { GIT_CONFIG_COUNT: '0' }, shell).said).toBe('git@github.com:a/b.git');
    expect(source('echo "[$GIT_SSH_COMMAND]"', { GIT_SSH_COMMAND: 'mine' }, shell).said).toBe('[mine]');
  });
});
