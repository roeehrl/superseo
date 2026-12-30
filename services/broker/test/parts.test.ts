/** The parts that need no browser: the configuration, the archive, the ledger, the veil, the proxy, the health. */
import { randomBytes } from 'node:crypto';
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { get as httpGet, request } from 'node:http';
import { type AddressInfo, createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { systemClock } from '@superseo/api-contract/primitives';
import { healthSchema, newIdentityKey, newSealingKey } from '@superseo/browser-protocol';
import { createTestClock } from '@superseo/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { keyOf } from '../src/chrome/keys.ts';
import { policyOf } from '../src/chrome/policy.ts';
import { createProxy } from '../src/chrome/proxy.ts';
import { ConfigError, readBrokerConfig } from '../src/config.ts';
import { createFilesFetch } from '../src/files-fetch.ts';
import { createHealthServer, healthOf, newCounts } from '../src/health.ts';
import { createLedger } from '../src/ledger.ts';
import { createLog } from '../src/log.ts';
import { asksFor, wallOf } from '../src/page/wall.ts';
import { packProfile, removeHalfWritten, unpackProfile } from '../src/profile/archive.ts';
import {
  pickAlternateSignInChoice,
  pickGoogleAccountChoice,
  pickGoogleSsoChoice,
  pickOauthConfirmChoice,
} from '../src/session/sign-in.ts';
import { createVeil } from '../src/veil.ts';

let dir: string;
beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'broker-parts-'));
});
afterAll(() => rm(dir, { recursive: true, force: true }));

describe('the configuration', () => {
  const [identity, sealing] = [newIdentityKey(), newSealingKey()];
  const passKey = Buffer.from(newIdentityKey().public_key).toString('base64');
  const files: Record<string, string> = {
    '/run/identity': `${Buffer.from(identity.private_key).toString('base64')}\n`,
    '/run/sealing': Buffer.from(sealing.private_key).toString('base64'),
    '/run/short': 'abcd',
  };
  const read = (path: string) => {
    const text = files[path];
    if (text === undefined) throw new Error('no such file');
    return text;
  };
  const good = {
    PATH: '/usr/bin',
    RUNNER_ORIGIN: 'http://api:8080/',
    BROKER_PASS_KEYS: `${passKey}, ${passKey}`,
    RELEASE: '1.4.0',
    BROKER_IDENTITY_KEY_FILE: '/run/identity',
    BROKER_SEALING_KEY_FILE: '/run/sealing',
  };
  it('reads the keys, and takes two sessions unless it is told', () => {
    expect(readBrokerConfig(good, read)).toMatchObject({
      origin: 'http://api:8080',
      sessions_most: 2,
      files_host: '*.r2.cloudflarestorage.com',
      pass_keys: [{ public_key: passKey }, { public_key: passKey }],
      identity: { public_key: Buffer.from(identity.public_key) },
      sealing: { public_key: Buffer.from(sealing.public_key) },
    });
    expect(readBrokerConfig({ ...good, BROKER_MAX_SESSIONS: '3' }, read).sessions_most).toBe(3);
  });
  it('names every problem at once', () => {
    const problems = (environment: Record<string, string>) => {
      try {
        readBrokerConfig(environment, read);
      } catch (error) {
        if (error instanceof ConfigError) return error.problems.join('\n');
      }
      return '';
    };
    const { RELEASE: _, ...without } = good;
    expect(problems({ ...without, DATABASE_URL: 'x', LOG_LEVEL: 'loud' })).toMatch(
      /DATABASE_URL.*\n(?:.*\n)*.*RELEASE: missing/,
    );
    // Codes and pictures of pages go over this line.
    for (const origin of [
      'http://runner.example',
      'http://10.0.0.5:8080',
      'http://[2001:db8::5]',
      'http://1',
    ]) {
      expect(problems({ ...good, RUNNER_ORIGIN: origin })).toBe('RUNNER_ORIGIN: Begins with https://');
    }
    const { BROKER_PASS_KEYS: __, ...unpinned } = good;
    expect(problems(unpinned)).toBe('BROKER_PASS_KEYS: missing');
    expect(problems({ ...good, BROKER_PASS_KEYS: 'abcd' })).toContain('32 bytes');
    expect(problems({ ...good, BROKER_FILES_HOST: 'https://files.example/' })).toContain('A host');
    expect(
      problems({ ...good, BROKER_IDENTITY_KEY_FILE: '/run/none', BROKER_SEALING_KEY_FILE: '/run/short' }),
    ).toMatch(/IDENTITY.*cannot be read\n.*SEALING.*32 bytes/);
  });
});

describe('the file of a profile', () => {
  const key = randomBytes(32);
  const make = async () => {
    const from = await mkdtemp(join(dir, 'home-'));
    await mkdir(join(from, 'profile/Default/Local Storage'), { recursive: true });
    await mkdir(join(from, 'profile/Default/Cache'), { recursive: true });
    await writeFile(join(from, 'profile/Default/Cookies'), randomBytes(2_500_000));
    await writeFile(join(from, 'profile/Default/Local Storage/1'), 'kept');
    await writeFile(join(from, 'profile/Default/History'), 'where it was');
    await writeFile(join(from, 'profile/Default/Cache/1'), 'a picture');
    return from;
  };
  it('has what the sites keep, and no history and no cache', async () => {
    const from = await make();
    const file = join(dir, 'org', 'a.profile');
    await packProfile({ from, file, key, revision: 3 });
    const into = join(dir, 'out');
    await unpackProfile({ file, into, key, revision: 3 });
    expect((await readdir(join(into, 'profile/Default'))).sort()).toEqual(['Cookies', 'Local Storage']);
    expect(await readFile(join(into, 'profile/Default/Cookies'))).toEqual(
      await readFile(join(from, 'profile/Default/Cookies')),
    );
    // One that is newer than the platform knows was written when its answer was lost.
    await unpackProfile({ file, into: join(dir, 'out2'), key, revision: 2 });
  });
  it('does not open when it is older, cut, changed, of another key, or gone', async () => {
    const file = join(dir, 'org', 'b.profile');
    await packProfile({ from: await make(), file, key, revision: 3 });
    const open = (over: object) => unpackProfile({ file, into: join(dir, 'bad'), key, revision: 3, ...over });
    await expect(open({ revision: 4 })).rejects.toThrow('of revision 3');
    await expect(open({ key: randomBytes(32) })).rejects.toThrow('does not open');
    await expect(open({ file: `${file}x` })).rejects.toThrow('there is no file');
    const whole = await readFile(file);
    // Cut exactly behind a part: every part that is left is sound, and the last is not the last.
    const first = 44 + 4 + whole.readUInt32BE(44) + 16;
    for (const damaged of [
      whole.subarray(0, first),
      whole.subarray(0, whole.length - 5),
      Buffer.concat([whole, Buffer.from('x')]),
    ]) {
      await writeFile(`${file}.bad`, damaged);
      await expect(open({ file: `${file}.bad` })).rejects.toThrow('does not open');
    }
  });
  it('opens every time, however the end of the archive meets the program that reads it', async () => {
    const from = await mkdtemp(join(dir, 'home-'));
    await mkdir(join(from, 'profile/Default'), { recursive: true });
    const file = join(dir, 'org', 'often.profile');
    for (let round = 0; round < 20; round += 1) {
      await writeFile(join(from, 'profile/Default/Cookies'), randomBytes(200 + round * 512));
      await packProfile({ from, file, key, revision: 1 });
      const at = (n: number) => ({ file, into: join(dir, `often-${n}`), key, revision: 1 });
      await Promise.all([1, 2, 3, 4, 5, 6].map((n) => unpackProfile(at(n))));
    }
  });
  it('leaves nothing half-written behind', async () => {
    const part = join(dir, 'org', 'c.profile.abc.part');
    await writeFile(part, 'half');
    await removeHalfWritten(dir);
    expect(await readdir(join(dir, 'org'))).not.toContain('c.profile.abc.part');
    expect(await readdir(join(dir, 'org'))).toContain('a.profile');
  });
});

describe('the list of what runs', () => {
  it('says after a kill what had crashed, until the platform has heard it', async () => {
    const file = join(dir, 'live.json');
    const entry = { session_id: crypto.randomUUID(), org_id: crypto.randomUUID(), cookies_changed: false };
    const before = await createLedger(file);
    await before.add(entry);
    await before.changed(entry.session_id, true);
    const after = await createLedger(file);
    expect(after.all()).toEqual([{ ...entry, state: 'crashed', cookies_changed: true }]);
    await after.told();
    expect((await createLedger(file)).all()).toEqual([]);
  });
});

describe('the veil', () => {
  it('hides a secret in every form in which a page gives it back', () => {
    const veil = createVeil();
    expect(veil.hide('nothing yet')).toBe('nothing yet');
    veil.add('p&ss "w" 🌳');
    veil.add('802461');
    expect(veil.hide(`a p&ss "w" 🌳 b ${encodeURIComponent('p&ss "w" 🌳')} 802461.`)).toBe(
      'a [hidden] b [hidden] [hidden].',
    );
    expect(veil.hide('802 461 and p&ss')).toBe('802 461 and p&ss');
  });
});

describe('the way out of a browser', () => {
  it('dials the address that it looked at, and never a closed one', async () => {
    const dialled: string[] = [];
    const server = createServer((socket) => {
      socket.once('data', () => socket.end('HTTP/1.1 200 OK\r\ncontent-length: 2\r\n\r\nok'));
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { connect } = await import('node:net');
    const names: Record<string, string[]> = {
      'good.example': ['93.184.215.14'],
      'inside.example': ['10.0.0.5'],
      'both.example': ['93.184.215.14', '127.0.0.1'],
      'mail.google.com': ['93.184.215.14'],
    };
    const proxy = await createProxy({
      reach: {
        resolve: async (host) => names[host] ?? Promise.reject(new Error('no such name')),
        connect({ address }) {
          dialled.push(address);
          return connect({ host: '127.0.0.1', port: (server.address() as AddressInfo).port });
        },
      },
      platform_hosts: ['own.example'],
      pace: systemClock,
      path: join(dir, 'proxy.sock'),
    });
    const socketPath = proxy.path;
    const plain = (address: string) =>
      new Promise<number>((resolve) => {
        httpGet({ socketPath, path: address, agent: false }, (answer) => {
          answer.resume();
          resolve(answer.statusCode ?? 0);
        });
      });
    const tunnel = (to: string) =>
      new Promise<number>((resolve) => {
        const asked = request({ socketPath, method: 'CONNECT', path: to, agent: false });
        asked.on('connect', (answer, socket) => {
          socket.destroy();
          resolve(answer.statusCode ?? 0);
        });
        asked.end();
      });
    expect(await plain('http://good.example/')).toBe(200);
    expect(await tunnel('good.example:443')).toBe(200);
    expect(dialled).toEqual(['93.184.215.14', '93.184.215.14']);
    for (const host of [
      'inside.example',
      'both.example',
      'mail.google.com',
      'own.example',
      'app.own.example',
      '127.0.0.1',
      'localhost',
      '169.254.169.254',
      '[::1]',
    ]) {
      expect(await tunnel(`${host}:443`)).toBe(403);
      expect(await plain(`http://${host}/`)).toBe(403);
    }
    expect(await tunnel('unknown.example:443')).toBe(502);
    expect(dialled).toHaveLength(2);
    expect(proxy.refused).toBe(18);
    await proxy.close();
    server.close();
  });
});

describe('the way to the file store', () => {
  const linkTo = (answers: (url: URL) => Response) => {
    const asked: string[] = [];
    const outside = (async (url: URL) => {
      asked.push(url.href);
      return answers(url);
    }) as unknown as typeof fetch;
    return { asked, of: (host: string) => createFilesFetch({ host, outside }) };
  };
  it('goes to the store of the platform, encrypted, and to nothing that an answer names', async () => {
    const { asked, of } = linkTo(({ pathname }) =>
      pathname === '/on'
        ? new Response(null, { status: 302, headers: { location: 'http://169.254.169.254/' } })
        : new Response('ok'),
    );
    const store = of('*.r2.cloudflarestorage.com');
    const good = 'https://acc.r2.cloudflarestorage.com/a?signature=s3cr3t';
    expect(await (await store(good)).text()).toBe('ok');
    for (const wrong of [
      'http://acc.r2.cloudflarestorage.com/a',
      'https://acc.r2.cloudflarestorage.com:8443/a',
      'https://r2.cloudflarestorage.com.evil.example/a?signature=s3cr3t',
      'https://evilr2.cloudflarestorage.com/a',
      'https://10.0.0.5/a',
      'https://localhost/a',
      'file:///etc/passwd',
    ]) {
      const error = await store(wrong).catch((one: Error) => one);
      expect(String(error), wrong).toBe('Error: A link of the platform does not lead to its file store');
    }
    await expect(of('files.example')('https://files.example/on')).rejects.toThrow('nobody follows');
    await expect(of('files.example')('https://a.files.example/')).rejects.toThrow('file store');
    expect(asked).toEqual([good, 'https://files.example/on']);
  });
  it('dials no address of this machine or its network, whatever the name says', async () => {
    const store = createFilesFetch({ host: 'localhost' });
    const error = await store('https://localhost/').catch((one: Error) => one);
    expect(String((error as Error).cause ?? error)).toContain('not on the public internet');
  });
});

describe('the policy of a browser', () => {
  it('names the hosts of the task, each no wider than the list means it', () => {
    const { URLAllowlist, URLBlocklist, DownloadRestrictions } = policyOf([
      'forum.example',
      '*.site.example',
    ]);
    expect(URLAllowlist).toEqual(['.forum.example', '.www.forum.example', 'site.example', 'about:blank']);
    expect(URLBlocklist).toContain('*');
    expect(DownloadRestrictions).toBe(3);
  });
});

describe('the keys', () => {
  it('are those of a keyboard, and nothing else', () => {
    expect(keyOf('A')).toMatchObject({ code: 'KeyA', shift: true, text: 'A' });
    expect(keyOf('Enter')).toMatchObject({ windowsVirtualKeyCode: 13 });
    expect(keyOf('ü')).toBeNull();
    expect(keyOf('constructor')).toBeNull();
  });
});

describe('the health', () => {
  it('has numbers alone, in the form of the protocol and of the metrics store', async () => {
    const vitals = {
      is_connected: false,
      sessions: 1,
      sessions_most: 2,
      session_memory: [300 * 1024 * 1024],
      memory: { used: 1024 ** 3, most: 2 * 1024 ** 3 },
      counts: newCounts(),
    };
    expect(healthSchema.parse(healthOf(vitals))).toMatchObject({ memory_share: 0.5, session_memory_mb: 300 });
    const log = createLog({ level: 'info', clock: createTestClock(), write: () => {} });
    let now = vitals;
    const server = createHealthServer({ vitals: async () => now, release: '1.4.0', log });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const at = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    expect((await fetch(`${at}/healthz`)).status).toBe(503);
    now = { ...vitals, is_connected: true };
    expect((await fetch(`${at}/healthz`)).status).toBe(200);
    expect(await (await fetch(`${at}/version`)).json()).toEqual({ release: '1.4.0' });
    expect(await (await fetch(`${at}/metrics`)).text()).toContain('superseo_broker_sessions 1\n');
    expect((await fetch(`${at}/else`)).status).toBe(404);
    server.close();
  });
});

describe('passkey fallback and chooser detection', () => {
  const frame = (partial: { title?: string; text?: string; headings?: string; path?: string }) => ({
    title: partial.title ?? 'Sign in',
    text: partial.text ?? '',
    text_length: (partial.text ?? '').length,
    headings: partial.headings ?? '',
    path: partial.path ?? '/signin',
    frames: [],
    answers: [],
    over: null,
  });

  it('detects passkey prompts, chooser screens, and expanded authenticator wordings', () => {
    expect(
      wallOf({
        frames: [frame({ text: 'Continue with your passkey to sign in to Codonic' })],
        fields: [],
        host: 'accounts.google.com',
      }),
    ).toBe('passkey');
    expect(
      wallOf({
        frames: [frame({ path: '/signin/v2/challenge/selection', text: 'Choose how you want to sign in' })],
        fields: [],
        host: 'accounts.google.com',
      }),
    ).toBe('sign_in');
    expect(asksFor([frame({ text: 'Enter the 6-digit code from 1Password' })])).toBe('authenticator_code');
    expect(asksFor([frame({ text: 'Enter your 2FA code to continue' })])).toBe('authenticator_code');
    expect(asksFor([frame({ text: 'We sent a code to the phone number ending in 41' })])).toBe('sms_code');
  });

  it('picks authenticator over password over mail over try-another-way and ignores unsafe links', () => {
    const all = { authenticator: true, password: true, mailbox: true };
    const none = new Set<string>();
    expect(
      pickAlternateSignInChoice(
        [
          'Forgot password?',
          'Use your password',
          'Get a verification code from the Google Authenticator app',
        ],
        all,
        none,
      ),
    ).toBe(2);
    expect(
      pickAlternateSignInChoice(['Forgot password?', 'Reset password', 'Enter your password'], all, none),
    ).toBe(2);
    expect(pickAlternateSignInChoice(['Cancel', 'Create an account', 'Try another way'], all, none)).toBe(2);
    expect(pickAlternateSignInChoice(['Try another way'], all, new Set(['Try another way']))).toBeNull();
    expect(
      pickAlternateSignInChoice(
        ['Try another way'],
        { authenticator: false, password: false, mailbox: false },
        none,
      ),
    ).toBeNull();
  });
});

describe('Google SSO detection and choices', () => {
  const frame = (partial: {
    title?: string;
    text?: string;
    headings?: string;
    path?: string;
    frames?: readonly string[];
    over?: { text: string; behind: number } | null;
  }) => ({
    title: partial.title ?? 'Sign in',
    text: partial.text ?? '',
    text_length: (partial.text ?? '').length,
    headings: partial.headings ?? '',
    path: partial.path ?? '/login',
    frames: partial.frames ?? [],
    answers: [],
    over: partial.over ?? null,
  });

  it('recognizes SSO-only login pages, login modals over long feeds, and Google Account Chooser', () => {
    expect(
      wallOf({
        frames: [frame({ title: 'Log in', text: 'Continue with Google to access your account.' })],
        fields: [],
        host: 'forum.example',
      }),
    ).toBe('sign_in');
    expect(
      wallOf({
        frames: [
          frame({
            title: 'Home',
            path: '/',
            text: 'a'.repeat(2_000),
            over: { text: 'Sign in to continue\nContinue with Google', behind: 1_800 },
          }),
        ],
        fields: [],
        host: 'forum.example',
      }),
    ).toBe('sign_in');
    expect(
      wallOf({
        frames: [
          frame({
            title: 'Sign in - Google Accounts',
            path: '/o/oauth2/v2/auth',
            text: 'Choose an account to continue to Forum',
          }),
        ],
        fields: [],
        host: 'accounts.google.com',
      }),
    ).toBe('sign_in');
  });

  it('picks Google SSO buttons, matching Account Chooser rows, and OAuth confirmation controls', () => {
    const none = new Set<string>();
    expect(
      pickGoogleSsoChoice(
        ['Continue with Apple', 'Sign up with Google', 'Continue with Google'],
        false,
        none,
      ),
    ).toBe(2);
    expect(pickGoogleSsoChoice(['Continue as Roy roy@codonic.example'], true, none)).toBe(0);
    expect(
      pickGoogleAccountChoice(
        ['Other Person other@example.com', 'Roy roy@codonic.example', 'Use another account'],
        'roy@codonic.example',
        none,
      ),
    ).toBe(1);
    expect(
      pickGoogleAccountChoice(
        ['Other Person other@example.com', 'Use another account'],
        'roy@codonic.example',
        none,
      ),
    ).toBe(1);
    expect(pickOauthConfirmChoice(['Cancel', 'Privacy Policy', 'Continue'], none)).toBe(2);
    expect(pickOauthConfirmChoice(['Continue'], new Set(['Continue']))).toBeNull();
  });
});
