/** The parts of the runner that need no platform: its configuration, sites, time, vault and recordings. */
import { mkdirSync, mkdtempSync, readdirSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { sealTo } from '@superseo/api/secrets/broker';
import { newSealingKey, sealBox } from '@superseo/browser-protocol';
import { createTestClock } from '@superseo/testing';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { ConfigError } from '../src/config.ts';
import { createLog } from '../src/log.ts';
import { readRunnerConfig } from '../src/runner/config.ts';
import { keepWhole, writeWhole } from '../src/runner/files.ts';
import { createIdentityStore, IdentityError } from '../src/runner/identity.ts';
import { createRunnerPlace } from '../src/runner/place.ts';
import { createRecordings } from '../src/runner/recordings.ts';
import { readSites, sitesIn } from '../src/runner/sites.ts';
import { createPlatformClock, createWatch } from '../src/runner/time.ts';
import { createUpdates, waitsForQuietMs } from '../src/runner/updates.ts';
import { createVault } from '../src/runner/vault.ts';
import { createSigner, digestOf } from './runner-world.ts';

const uuid = (n: number) => `20000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const [org_id, account_id, recording_id] = [uuid(1), uuid(2), uuid(3)];
const origin = 'https://forum.example';
const day = 24 * 60 * 60_000;
let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'runner-parts-'));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe('the configuration', () => {
  const good = { RUNNER_ORIGIN: 'https://runner.example/', RELEASE: '1.0.0', PATH: '/bin' };

  it('needs an address and a release, and has a default for the rest', () => {
    expect(readRunnerConfig(good)).toMatchObject({
      origin: 'https://runner.example',
      digest: null,
      image_kind: 'container',
      sessions_most: 2,
    });
    const digest = digestOf('a');
    expect(readRunnerConfig({ ...good, RUNNER_DIGEST: digest }).digest).toBe(digest);
    expect(readRunnerConfig({ ...good, RUNNER_ORIGIN: 'http://api:8080' }).origin).toBe('http://api:8080');
  });

  it('says every problem at once, and sends nothing in clear over the internet', () => {
    const wrong = { RUNNER_ORIGIN: 'http://runner.example', RUNNER_COLOR: 'red', RUNNER_DIGEST: 'latest' };
    let problems: readonly string[] = [];
    try {
      readRunnerConfig(wrong);
    } catch (error) {
      problems = (error as ConfigError).problems;
    }
    expect(problems.join('\n')).toMatch(/RUNNER_COLOR.*\n(?:.*\n)*.*https/);
    expect(problems).toHaveLength(4);
    // An address with no dot in it is an address all the same.
    for (const address of ['http://[2001:db8::1]', 'http://10.0.0.5', 'http://[::1]:8080']) {
      expect(() => readRunnerConfig({ ...good, RUNNER_ORIGIN: address })).toThrow('Begins with https://');
    }
    expect(readRunnerConfig({ ...good, RUNNER_ORIGIN: 'http://localhost:8080' }).origin).toContain(
      'localhost',
    );
  });
});

it('reads the list of sites as a person writes it, and opens nothing without one', () => {
  expect(readSites('# mine\nForum.example  # the forum\r\n\n*.other.example\nforum.example.\n')).toEqual({
    hosts: ['forum.example', '*.other.example'],
    wrong: [],
  });
  expect(readSites('https://forum.example/\n*\nlocalhost\ngood.example').wrong).toEqual([1, 2, 3]);
  expect(sitesIn(join(dir, 'nowhere'))).toEqual({ hosts: [], wrong: [] });
});

describe('time', () => {
  it('goes by the platform, and says how far the machine is off', () => {
    const machine = createTestClock();
    const time = createPlatformClock(machine);
    const at = (ms: number) => new Date(machine.now().getTime() + ms);
    expect(time.set(at(900))).toBe(0);
    expect(time.offSeconds).toBe(0);
    expect(time.set(at(-3_600_000))).toBe(-3_600_000);
    expect(time.clock.now()).toEqual(at(-3_600_000));
    // The way of the message is no jump.
    expect(time.set(at(-3_599_000))).toBe(0);
    expect(time.set(at(0))).toBe(3_600_000);
    expect(time.offSeconds).toBe(0);
  });

  it('sees that the machine was asleep, for a day', async () => {
    const machine = createTestClock();
    const naps: number[] = [];
    const watch = createWatch(machine, (ms) => naps.push(ms));
    const over = new AbortController();
    const ended = watch.run(over.signal).catch(() => {});
    await machine.advance(60_000);
    expect(watch.health()).toEqual({ asleep_minutes_24h: 0 });
    // A sleep: the time is another one, and no wait ended in between.
    machine.set(new Date(machine.now().getTime() + 40 * 60_000));
    await machine.advance(15_000);
    expect(naps).toHaveLength(1);
    expect(watch.health()).toMatchObject({ asleep_minutes_24h: 40, woke_at: expect.any(String) });
    over.abort();
    await ended;
    machine.set(new Date(machine.now().getTime() + day + 60_000));
    expect(watch.health()).toEqual({ asleep_minutes_24h: 0 });
  });
});

it('keeps its keys whole, and says when they cannot be read', async () => {
  const store = createIdentityStore(dir);
  expect(store.read()).toBeNull();
  const made = await store.make();
  const inHex = (one: typeof made | null) =>
    [one?.identity, one?.sealing]
      .flatMap((pair) => [pair?.private_key ?? [], pair?.public_key ?? []])
      .concat([one?.profiles ?? []])
      .map((key) => Buffer.from(key).toString('hex'));
  expect(inHex(store.read())).toEqual(inHex(made));
  expect(statSync(join(dir, 'identity.json')).mode & 0o777).toBe(0o600);
  writeFileSync(join(dir, 'identity.json'), '{"identity":"half a k');
  expect(() => store.read()).toThrow(IdentityError);
  await store.forget();
  expect(store.read()).toBeNull();
});

describe('the vault', () => {
  const keys = newSealingKey();
  const vaultOf = () => createVault({ folder: join(dir, 'vault'), org_id, sealing_key: keys.private_key });
  const boxOf = async (n: number, kind: 'password' | 'totp_seed', value: string, to = keys.public_key) => ({
    vault_entry_id: uuid(n),
    account_id,
    entry_kind: kind,
    origin,
    sealed: Buffer.from(await sealTo(to, value, { org_id, account_id, kind, origin })).toString('base64'),
  });

  it('opens an entry only when it is typed, and only for its account', async () => {
    const vault = vaultOf();
    await vault.set(await boxOf(10, 'password', 'correct horse'));
    await vault.set(await boxOf(11, 'totp_seed', 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP'));
    expect(vault.ids().sort()).toEqual([uuid(10), uuid(11)]);
    const entries = vaultOf().of(account_id);
    const password = entries.find(({ kind }) => kind === 'password');
    expect(password).toMatchObject({ id: uuid(10), origin });
    expect(await password?.open()).toBe('correct horse');
    expect(vault.of(uuid(99))).toEqual([]);
    await vault.remove(uuid(10));
    await expect(password?.open()).rejects.toThrow('removed');
    expect(vault.ids()).toEqual([uuid(11)]);
  });

  it('refuses a box that is of no use, while the person is still there', async () => {
    const vault = vaultOf();
    const strange = await boxOf(12, 'password', 'correct horse', newSealingKey().public_key);
    await expect(vault.set(strange)).rejects.toThrow('does not open on this machine');
    // A box of one site is no box of another.
    const moved = { ...(await boxOf(12, 'password', 'correct horse')), origin: 'https://other.example' };
    await expect(vault.set(moved)).rejects.toThrow('does not open');
    await expect(vault.set(await boxOf(13, 'totp_seed', 'no seed!'))).rejects.toThrow('authenticator');
    expect(vault.ids()).toEqual([]);
  });
});

it('gives a recording in pieces, and keeps none for more than 30 days', async () => {
  const clock = createTestClock();
  const recordings = createRecordings(join(dir, 'recordings'), clock);
  const path = join(dir, 'film.webm');
  writeFileSync(path, 'a film of ten');
  await recordings.keep({
    recording_id,
    session_id: uuid(4),
    path,
    content_type: 'video/webm',
    size_bytes: 13,
  });
  expect(readdirSync(dir)).toEqual(['recordings']);
  const file = join(dir, 'recordings', `${recording_id}.webm`);
  utimesSync(file, clock.now(), clock.now());
  const read = (offset: number, bytes_most: number) => recordings.read({ recording_id, offset, bytes_most });
  expect(await read(0, 6)).toEqual({
    base64: Buffer.from('a film').toString('base64'),
    size_bytes: 13,
    content_type: 'video/webm',
    is_last: false,
  });
  expect(await read(6, 100)).toMatchObject({
    base64: Buffer.from(' of ten').toString('base64'),
    is_last: true,
  });
  expect(await read(500, 100)).toMatchObject({ base64: '', is_last: true });
  await clock.advance(29 * day);
  expect(await recordings.removeOld()).toBe(0);
  await clock.advance(2 * day);
  expect(await recordings.removeOld()).toBe(1);
  await expect((async () => read(0, 6))()).rejects.toThrow('not on the machine');
});

it('leaves the old file, or the new one, and never half of it', async () => {
  await writeWhole(join(dir, 'a'), 'one');
  await expect(keepWhole(join(dir, 'missing'), join(dir, 'a'))).rejects.toThrow();
  expect(readdirSync(dir)).toEqual(['a']);
});

describe('as the place of a broker', () => {
  it('opens a mailed code for its session alone, and has a key for each profile', async () => {
    const clock = createTestClock();
    const store = createIdentityStore(join(dir, 'keys'));
    const log = createLog({ level: 'error', clock, write() {} });
    const identity = await store.make();
    const place = createRunnerPlace({
      identity,
      runner: {
        id: uuid(5),
        org_id,
        label: 'The Mac mini',
        enrolled_at: clock.now().toISOString(),
        pass_keys: [],
      },
      about: {
        image_kind: 'vm',
        version: '1.0.0',
        release_digest: null,
        release_key_id: null,
        signature_ok: null,
        installed_at: null,
      },
      data: dir,
      config: dir,
      vault: createVault({ folder: dir, org_id, sealing_key: identity.sealing.private_key }),
      recordings: createRecordings(dir, clock),
      updates: createUpdates({
        version: '1.0.0',
        keys: new Map(),
        offers: dir,
        results: dir,
        data: dir,
        clock,
        log,
      }),
      time: createPlatformClock(clock),
      watch: createWatch(clock, () => {}),
      log,
      quiet: () => Promise.resolve(),
      onWelcome() {},
      onPassKeys() {},
      wipe: store.forget,
    });
    expect(place.audience()).toBe(`runner:${uuid(5)}`);
    const about = { purpose: 'mailed_code', id: uuid(6) } as const;
    const sealed = sealBox(identity.sealing.public_key, Buffer.from('123456'), about);
    expect(place.mailedCode(sealed, uuid(6))).toBe('123456');
    expect(() => place.mailedCode(sealed, uuid(7))).toThrow();
    const keyOf = async (id: string) => place.profile({ profile: { id } } as never)?.key();
    expect(await keyOf(uuid(8))).toEqual(await keyOf(uuid(8)));
    expect(await keyOf(uuid(8))).not.toEqual(await keyOf(uuid(9)));
    expect(Object.keys(place.health?.() ?? {}).length).toBeLessThanOrEqual(10);
  });
});

it('hands a release out when no session runs, or after twelve hours', async () => {
  const clock = createTestClock();
  const signer = createSigner('2027-1');
  const updates = createUpdates({
    version: '1.0.0',
    keys: new Map([[signer.id, signer.raw]]),
    offers: join(dir, 'offers'),
    results: join(dir, 'results'),
    data: dir,
    clock,
    log: createLog({ level: 'error', clock, write() {} }),
  });
  const isBusy = () => new Promise<void>(() => {});
  await updates.take(signer.sign('1.1.0', digestOf('a')), isBusy);
  // A newer one takes its place, and is the one that goes.
  await updates.take(signer.sign('1.2.0', digestOf('b')), isBusy);
  await clock.advance(waitsForQuietMs - 60_000);
  expect(updates.waiting).toBe('1.2.0');
  expect(readdirSync(dir)).toEqual([]);
  await clock.advance(60_000);
  await expect.poll(() => readdirSync(dir)).toEqual(['offers']);
  await expect.poll(() => readdirSync(join(dir, 'offers'))).toEqual(['next.release']);
  expect(updates.waiting).toBeNull();
});

it('tells each result once, the oldest first, and a false release keeps no true one away', async () => {
  const clock = createTestClock();
  const signer = createSigner('2027-1');
  const results = join(dir, 'results');
  mkdirSync(results);
  const updates = createUpdates({
    version: '1.0.0',
    keys: new Map([[signer.id, signer.raw]]),
    offers: join(dir, 'offers'),
    results,
    data: dir,
    clock,
    log: createLog({ level: 'error', clock, write() {} }),
  });
  const now = () => Promise.resolve();
  const forged = createSigner(signer.id).sign('1.1.0', digestOf('b'));
  await expect(updates.take(forged, now)).rejects.toThrow('does not check');
  const said = { version: '1.1.0', stayed: false, back_to: '1.0.0' };
  await clock.advance(1_000);
  const of = (reason: string) =>
    JSON.stringify({ ...said, at: clock.now().toISOString(), took_seconds: 0, reason });
  writeFileSync(join(results, 'refused.json'), of('unknown_key'));
  await clock.advance(1_000);
  writeFileSync(join(results, 'last.json'), of('did_not_start'));
  expect(updates.news()).toMatchObject({ ...said, reason: 'bad_signature' });
  expect(updates.news()).toMatchObject({ ...said, reason: 'unknown_key' });
  expect(updates.news()).toMatchObject({ ...said, reason: 'did_not_start' });
  expect(updates.news()).toBeNull();
  expect(updates.about()).toMatchObject({ reason: 'did_not_start' });

  rmSync(join(results, 'last.json'));
  await updates.take(signer.sign('1.1.0', digestOf('a')), now);
  await expect.poll(() => readdirSync(dir)).toContain('offers');
});
