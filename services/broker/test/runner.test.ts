/**
 * The runner against the real API and its line, with a real browser on local pages: enrolment, the limits that the
 * machine sets itself, what it keeps, releases, and the revocation. Chapter 26 section 9.
 */
import { randomUUID } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { join } from 'node:path';
import { sealTo } from '@superseo/api/secrets/broker';
import { codonic } from '@superseo/api/testing';
import {
  createLiveApp,
  endAll,
  type LiveApp,
  noted,
  signedInAt,
  signInAgain,
  takeAnyKind,
} from '@superseo/api/testing/browser';
import { systemClock } from '@superseo/api-contract/primitives';
import { FaultError, newIdentityKey, vouchFor } from '@superseo/browser-protocol';
import { buildTask } from '@superseo/testing/builders/plans';
import { buildProduct } from '@superseo/testing/builders/product';
import { buildAccount, buildVenue } from '@superseo/testing/builders/venue';
import { afterAll, afterEach, beforeAll, expect, test, vi } from 'vitest';
import { forgetQueued } from '../../api/test/routes/main/browser/world.ts';
import { createLog } from '../src/log.ts';
import { enroll } from '../src/runner/enroll.ts';
import { createIdentityStore } from '../src/runner/identity.ts';
import { readReleaseFile } from '../src/runner/release.ts';
import { createRunner, type Runner } from '../src/runner/runner.ts';
import { openSocket } from '../src/socket.ts';
import { createSigner, digestOf, letTimePass, machineClock, machineFolders } from './runner-world.ts';
import { type Answer, createSite, type Site } from './site.ts';
import { hasJail, programsOf, until, workDir } from './world.ts';

// Most of them start a browser in its jail, which only Linux has. Those that start none are a `test`, and run anywhere.
const it = test.runIf(hasJail);

const org_id = codonic.id;
const host = 'forum.example';
const origin = `https://${host}`;
const signer = createSigner('2027-1');
const about = {
  image_kind: 'container',
  version: '1.0.0',
  release_digest: digestOf('a'),
  release_key_id: signer.id,
  signature_ok: true,
  installed_at: null,
} as const;
let live: LiveApp;
let site: Site;
let stopTime: () => void;
let undo: (() => Promise<unknown>)[] = [];
let logged: string[] = [];

beforeAll(async () => {
  site = await createSite(({ path, method, cookie, body }): Answer | string => {
    const isIn = cookie.includes('sid=in');
    if (path === '/login' && method === 'POST') {
      const isRight = new URLSearchParams(body).get('p') === 'correct horse';
      return isRight
        ? {
            status: 303,
            headers: { location: '/', 'set-cookie': 'sid=in; Path=/; Max-Age=864000; HttpOnly; Secure' },
          }
        : { status: 303, headers: { location: '/login?wrong' } };
    }
    if (path.startsWith('/login')) {
      return '<title>Log in</title><h1>Log in</h1><form action="/login" method="post"><label>Email <input name="e" type="email" autocomplete="username" value="dana@codonic.example"></label><label>Password <input name="p" type="password" autocomplete="current-password"></label><button>Log in</button></form>';
    }
    return isIn
      ? '<title>The forum</title><h1>Welcome back</h1><a href="/logout">Log out</a>'
      : '<title>The forum</title><h1>The forum</h1><a href="/login">Log in</a>';
  });
  live = await createLiveApp();
  stopTime = letTimePass(live.app.clock);
});
afterEach(async () => {
  for (const work of undo.reverse()) await work();
  [undo, logged] = [[], []];
  await endAll(live);
});
afterAll(async () => {
  stopTime?.();
  await live?.close();
  await site?.close();
});

const newCode = async (label: string) => {
  await signInAgain(live);
  const { runner, code } = await live.app.as.admin.ok('runner.enroll_start', { label });
  return { id: runner.id, code: code as string };
};

async function machineOf(options: { sites?: readonly string[]; behind?: number } = {}) {
  const machine = machineClock(live.app.clock, options.behind);
  const made = machineFolders(options.sites ?? [host]);
  const work = await workDir();
  undo.push(() => rm(work, { recursive: true, force: true }));
  undo.push(() => rm(made.root, { recursive: true, force: true }));
  const { folders } = made;
  const store = createIdentityStore(folders.keys);
  const enrol = (code: string) =>
    enroll({
      store,
      code,
      origin: live.origin,
      socket: openSocket,
      about,
      clock: machine,
      newId: randomUUID,
    });
  function start(): Runner {
    const runner = createRunner({
      store,
      about,
      keys: new Map([[signer.id, signer.raw]]),
      folders,
      origin: live.origin,
      socket: openSocket,
      programs: programsOf(site),
      reach: site.reach,
      fetch: live.app.fakes.files.fetch,
      machine,
      log: createLog({ level: 'debug', clock: machine, write: (line) => void logged.push(line) }),
      sessions_most: 2,
      work,
    });
    const ended = runner.run();
    undo.push(async () => {
      await runner.stop(0);
      await ended;
    });
    return runner;
  }
  return { ...made, store, work, enrol, start };
}
async function enrolled(label: string, options: Parameters<typeof machineOf>[0] = {}) {
  const machine = await machineOf(options);
  const { id, code } = await newCode(label);
  await machine.enrol(code);
  const runner = machine.start();
  await until(() => runner.status().connected, 'The runner did not connect').catch((error: Error) => {
    throw new Error(`${error.message}\n${logged.join('\n')}`);
  });
  return { ...machine, id, runner };
}

/** The account's own work at the forum, on the machine it is signed in at. */
async function signedInWork(runner_id: string) {
  const { build } = live.app;
  const venue = await buildVenue(build, { hosts: [host], url: `${origin}/` });
  const product = await buildProduct(build, { org_id });
  const account = await buildAccount(build, { org_id, venue_id: venue.id, handle: 'dana' });
  const profile = await signedInAt(live, account.id, runner_id);
  // This machine has no file of it yet.
  await live.app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
    trx.updateTable('browser_profiles').set({ revision: 0 }).where('id', '=', profile.id).execute(),
  );
  const open = async () => {
    const task = await buildTask(build, {
      org_id,
      product_id: product.id,
      venue_id: venue.id,
      account_id: account.id,
      kind: 'communities.community_post',
      state: 'preparing',
      route: 'browser',
    });
    const { id } = await live.app.as.member.ok('browser.session_open', {
      task_id: task.id,
      account_id: account.id,
    });
    await live.port.wake(org_id);
    return id;
  };
  return { venue, account, profile, open };
}
/** The password of an account at a site, sealed to the vault of this machine. */
async function passwordIn(machine: Awaited<ReturnType<typeof enrolled>>, account_id: string, at: string) {
  const what = { account_id, kind: 'password' as const, origin: at };
  const { sealing } = machine.store.read() ?? {};
  const sealed = await sealTo(sealing?.public_key ?? new Uint8Array(), 'correct horse', { org_id, ...what });
  await signInAgain(live);
  const entry = await live.app.as.admin.ok('browser.vault_set', {
    ...what,
    label: 'The forum',
    at: { place: 'runner', runner_id: machine.id },
    sealed: Buffer.from(sealed).toString('base64'),
  });
  await until(() => existsSync(join(machine.folders.data, 'vault', `${entry.id}.box`)), 'No box');
  return entry;
}
const session = (id: string) => live.app.find('browser_sessions', id);
const inState = (id: string, state: string) =>
  until(async () => (await session(id))?.state === state, `The session is not ${state}`).catch(
    async (error: Error) => {
      const row = await session(id);
      const asked = await live.app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
        trx.selectFrom('handoffs').select(['reason', 'detail']).where('session_id', '=', id).execute(),
      );
      throw new Error(
        `${error.message}, but ${row?.state} (${row?.end_reason}) ${JSON.stringify(asked)} ${JSON.stringify(site.asked.map(({ method, path, body, cookie }) => [method, path, body, cookie]))}\n${logged.join('\n')}`,
      );
    },
  );

test('enrols with the code of the app, and is a machine that the app shows', async () => {
  const machine = await machineOf();
  const runner = machine.start();
  // Nobody enrolled it: it waits and says so, and it does not end.
  await until(() => runner.status().trouble?.includes('not enrolled'));
  const { id, code } = await newCode('The Mac mini');
  expect(await machine.enrol(` ${code.toLowerCase()} `)).toMatchObject({ id, org_id, label: 'The Mac mini' });
  await until(() => runner.status().connected);
  expect(runner.status()).toMatchObject({ label: 'The Mac mini', trouble: null });

  const file = join(machine.folders.keys, 'identity.json');
  expect(statSync(file).mode & 0o777).toBe(0o600);
  const identity = machine.store.read();
  const row = await live.app.find('runners', id);
  expect(row).toMatchObject({ state: 'enrolled', enroll_code_hash: null });
  expect(row?.public_key?.equals(Buffer.from(identity?.identity.public_key ?? []))).toBe(true);
  // The app learns counts, and never which sites these are.
  await until(async () => (await live.app.find('runners', id))?.round_trip_ms !== null, 'No beat', 60_000);
  const { health } = (await live.app.find('runners', id)) ?? {};
  expect(health).toMatchObject({ sites: 1, profiles: 0, asleep_minutes_24h: 0, clock_off_seconds: 0 });
  expect(JSON.stringify(health)).not.toContain(host);

  // Once enrolled it takes no other code, and its code works for nobody else.
  await expect(machine.enrol((await newCode('Another')).code)).rejects.toThrow('enrolled already');
  await expect((await machineOf()).enrol(code)).rejects.toThrow('used already');
});

test('refuses a code after its ten minutes, and keeps its keys for the next one', async () => {
  const machine = await machineOf();
  const late = await newCode('Late');
  await live.app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
    trx
      .updateTable('runners')
      .set({ enroll_expires_at: live.app.clock.now() })
      .where('id', '=', late.id)
      .execute(),
  );
  await expect(machine.enrol(late.code)).rejects.toThrow('10 minutes');
  await expect(machine.enrol('12')).rejects.toThrow('A code looks like');
  const before = machine.store.read();
  expect(before?.runner).toBeNull();
  const next = await newCode('In time');
  await machine.enrol(next.code);
  expect(machine.store.read()?.identity.public_key).toEqual(before?.identity.public_key);

  // The answer was lost on the way: the platform knows the keys, and no code is needed a second time.
  const after = machine.store.read();
  if (after === null) throw new Error('No keys');
  writeFileSync(
    join(machine.folders.keys, 'identity.json'),
    JSON.stringify({
      ...JSON.parse(readFileSync(join(machine.folders.keys, 'identity.json'), 'utf8')),
      runner: null,
    }),
  );
  expect(await machine.enrol('AAAA-AAAA-AAAA')).toMatchObject({ id: next.id, label: 'In time' });
});

it('signs in with the secret of its own vault, and keeps the profile and the film', async () => {
  const machine = await enrolled('With a vault');
  const { account, profile, open } = await signedInWork(machine.id);
  const entry = await passwordIn(machine, account.id, origin);
  const box = readFileSync(join(machine.folders.data, 'vault', `${entry.id}.box`), 'utf8');
  expect(box).not.toContain('correct horse');

  const first = await open();
  await inState(first, 'running');
  expect(site.asked.filter(({ method }) => method === 'POST').at(-1)?.body).toContain('correct+horse');
  const seen = await live.app.as.member.call('browser.read', { session_id: first, url: `${origin}/` });
  expect(JSON.stringify(seen)).toContain('Welcome back');
  await live.app.as.member.ok('browser.session_close', { session_id: first });
  await live.port.wake(org_id);
  await inState(first, 'stopped');
  expect(readdirSync(join(machine.folders.data, 'profiles'))).toEqual([`${profile.id}.profile`]);
  const films = readdirSync(join(machine.folders.data, 'recordings'));
  expect(films).toHaveLength(1);
  const recording = await live.app.find('recordings', (films[0] ?? '').replace('.webm', ''));
  expect(recording).toMatchObject({
    place: 'runner',
    runner_id: machine.id,
    state: 'stored',
  });
  expect(logged.join('\n')).not.toContain('correct horse');

  // The next session finds the cookies of the first, and types nothing.
  const posts = site.asked.filter(({ method }) => method === 'POST').length;
  const second = await open();
  await inState(second, 'running');
  const again = await live.app.as.member.call('browser.read', { session_id: second, url: `${origin}/` });
  expect(JSON.stringify(again)).toContain('Welcome back');
  expect(site.asked.filter(({ method }) => method === 'POST')).toHaveLength(posts);
  await live.app.as.member.ok('browser.session_close', { session_id: second });
  await live.port.wake(org_id);
  await inState(second, 'stopped');

  await live.app.as.admin.ok('browser.vault_remove', { vault_entry_id: entry.id });
  expect(await forgetQueued(live.app)).toEqual(['removed']);
  await until(() => readdirSync(join(machine.folders.data, 'vault')).length === 0, 'The box stayed');
});

it('deletes the profile, the secret and the film that were removed while it was off, and nothing else', async () => {
  const machine = await enrolled('Off for a while');
  const held = (folder: string) => readdirSync(join(machine.folders.data, folder)).sort();
  /** An account that has signed in once: its secret, its profile and the film of the session. */
  const used = async () => {
    const { account, profile, open } = await signedInWork(machine.id);
    const entry = await passwordIn(machine, account.id, origin);
    const id = await open();
    await inState(id, 'running');
    await live.app.as.member.ok('browser.session_close', { session_id: id });
    await live.port.wake(org_id);
    await inState(id, 'stopped');
    const recording = await live.app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
      trx.selectFrom('recordings').select('id').where('session_id', '=', id).executeTakeFirstOrThrow(),
    );
    return { profile_id: profile.id, vault_entry_id: entry.id, recording_id: recording.id };
  };
  const [gone, stays] = [await used(), await used()];
  const all = () => [held('profiles'), held('vault'), held('recordings')];
  const filesOf = (...of: (typeof gone)[]) => [
    of.map(({ profile_id }) => `${profile_id}.profile`).sort(),
    of.map(({ vault_entry_id }) => `${vault_entry_id}.box`).sort(),
    of.map(({ recording_id }) => `${recording_id}.webm`).sort(),
  ];
  expect(all()).toEqual(filesOf(gone, stays));

  await machine.runner.stop(0);
  await signInAgain(live);
  const { admin } = live.app.as;
  const { profile_id, vault_entry_id, recording_id } = gone;
  const being = { on_runner: 'being_removed' };
  expect(await admin.ok('browser.profile_reset', { profile_id })).toMatchObject(being);
  expect(await admin.ok('browser.vault_remove', { vault_entry_id })).toMatchObject(being);
  expect(await admin.ok('browser.recording_delete', { recording_id })).toMatchObject(being);
  expect(await forgetQueued(live.app)).toEqual(['when_back', 'when_back', 'when_back']);
  expect(all(), 'a machine that is off').toEqual(filesOf(gone, stays));

  const again = machine.start();
  await until(() => again.status().connected, 'It did not come back');
  await until(() => JSON.stringify(all()) === JSON.stringify(filesOf(stays)), 'Something stayed').catch(
    (error: Error) => {
      throw new Error(`${error.message}: ${JSON.stringify([all(), filesOf(stays)])}\n${logged.join('\n')}`);
    },
  );
});

test('opens no site that its own list does not have, whoever signed the pass', async () => {
  const machine = await enrolled('With a list', { sites: ['elsewhere.example'] });
  const { open } = await signedInWork(machine.id);
  const asked = site.asked.length;
  const id = await open();
  await until(async () => (await machine.runner.vitals()).counts.sessions_not_taken > 0, 'Not refused');
  expect((await session(id))?.state).not.toBe('running');
  expect(site.asked).toHaveLength(asked);
});

test('hands a signed release to the updater, refuses any other, and reports what became of it', async () => {
  await takeAnyKind(live);
  const machine = await enrolled('With releases');
  const offered = join(machine.folders.offers, 'next.release');
  const tell = (offer: object) =>
    live.port.brokers.ask(`runner:${machine.id}`, 'update', offer as never) as Promise<unknown>;

  const good = signer.sign('1.1.0', digestOf('b'));
  const swapped = { ...good, images: { container: digestOf('c') } };
  await expect(tell(swapped)).rejects.toThrow(FaultError);
  await expect(tell(createSigner('2027-9').sign('1.1.0', digestOf('b')))).rejects.toThrow('does not know');
  await expect(tell(createSigner(signer.id).sign('1.1.0', digestOf('b')))).rejects.toThrow('does not check');
  await expect(tell(signer.sign('0.9.0', digestOf('b')))).rejects.toThrow('older');
  expect(existsSync(offered)).toBe(false);
  const updated = (values: object) =>
    until(async () => {
      const { last_update } = (await live.app.find('runners', machine.id)) ?? {};
      return Object.entries(values).every(([name, value]) => (last_update as never)?.[name] === value);
    }, JSON.stringify(values));
  await updated({ stayed: false, back_to: '1.0.0' });
  // One that nobody signed is an attack on this machine, and the owner hears of it.
  await until(
    async () => (await noted(live, machine.id, 'runner_release_refused')).length === 2,
    'Not noted',
  );

  await tell(good);
  await until(() => existsSync(offered), 'No offer');
  expect(readReleaseFile(readFileSync(offered, 'utf8'))).toEqual(good);
  const at = new Date(live.app.clock.now().getTime() + 1_000).toISOString();
  const result = { version: '1.1.0', at, stayed: false, took_seconds: 31, back_to: '1.0.0' };
  writeFileSync(join(machine.folders.results, 'last.json'), JSON.stringify(result));
  await updated({ version: '1.1.0', took_seconds: 31 });
  // What did not stay is not tried again by itself.
  await rm(offered);
  await tell(good);
  await systemClock.wait(300);
  expect(existsSync(offered)).toBe(false);
});

test('believes a new key for passes only when the one it was enrolled with vouches for it', async () => {
  const machine = await enrolled('Key change');
  await machine.runner.stop(0);
  const { secrets } = live.app.main.api.ports;
  const [real] = secrets.passPublicKeys();
  if (real === undefined) throw new Error('No key');
  const identity = machine.store.read();
  if (identity?.runner == null) throw new Error('Not enrolled');
  expect(identity.runner.pass_keys).toEqual([real]);
  // The platform signs with a key that this machine has never heard of.
  const old = newIdentityKey();
  const before = { id: 'pk_old', public_key: Buffer.from(old.public_key).toString('base64') };
  await machine.store.enrolled(identity, { ...identity.runner, pass_keys: [before] });
  const known = () => machine.store.read()?.runner?.pass_keys;
  const first = machine.start();
  await until(() => first.status().connected, 'It did not connect');
  expect(known()).toEqual([before]);
  await until(async () => {
    const row = await live.app.find('runners', machine.id);
    return (row?.health as { pass_keys_unknown?: number } | undefined)?.pass_keys_unknown === 1;
  }, 'The platform does not know');
  await first.stop(0);

  const vouched_by = vouchFor(real.public_key, [{ ...before, private_key: old.private_key }]);
  const vouches = vi.spyOn(secrets, 'passPublicKeys').mockReturnValue([{ ...real, vouched_by } as never]);
  undo.push(async () => vouches.mockRestore());
  const second = machine.start();
  await until(() => second.status().connected, 'It did not connect again');
  await until(() => known()?.[0]?.public_key === real.public_key, 'The new key was not kept');
});

it('is empty after a revocation, and comes back only as a new machine', async () => {
  const machine = await enrolled('To be revoked');
  const { open } = await signedInWork(machine.id);
  const id = await open();
  await until(() => readdirSync(machine.work).length > 0);
  for (const folder of ['profiles', 'recordings', 'vault']) {
    const { writeWhole } = await import('../src/runner/files.ts');
    await writeWhole(join(machine.folders.data, folder, 'left'), 'x');
  }
  const before = machine.store.read();
  await signInAgain(live);
  await live.app.as.admin.ok('runner.revoke', { runner_id: machine.id });
  await live.port.wake(org_id);
  await until(() => machine.runner.status().trouble?.includes('not enrolled'), 'It is not empty');
  expect(readdirSync(machine.folders.keys)).toEqual([]);
  expect(readdirSync(machine.folders.data).filter((name) => name !== 'live.json')).toEqual([]);
  expect(readdirSync(machine.work)).toEqual([]);
  expect((await session(id))?.state).not.toBe('running');

  const { code, id: next } = await newCode('Back again');
  await machine.enrol(code);
  await until(() => machine.runner.status().connected);
  expect(next).not.toBe(machine.id);
  expect(machine.store.read()?.identity.public_key).not.toEqual(before?.identity.public_key);
});

test('learns that it was revoked when it was off, and deletes what it has', async () => {
  const machine = await enrolled('Off');
  await machine.runner.stop(0);
  await signInAgain(live);
  await live.app.as.admin.ok('runner.revoke', { runner_id: machine.id });
  expect(machine.store.read()).not.toBeNull();
  const again = machine.start();
  await until(() => again.status().trouble?.includes('not enrolled'), 'It is not empty');
  expect(machine.store.read()).toBeNull();
});

it('works by the time of the platform when its own clock is wrong', async () => {
  const machine = await enrolled('Behind', { behind: 3 * 60 * 60_000 });
  const { open } = await signedInWork(machine.id);
  await until(
    async () => {
      const { health } = (await live.app.find('runners', machine.id)) ?? {};
      return Math.abs(Number((health as { clock_off_seconds?: number })?.clock_off_seconds) - 10_800) < 5;
    },
    'The app does not show it',
    60_000,
  );
  // A pass lasts minutes, so by the machine's own clock none would have begun.
  const id = await open();
  await until(() => logged.join('').includes('A session begins'), 'No session');
  expect((await machine.runner.vitals()).counts.sessions_not_taken).toBe(0);
  expect(logged.join('')).toContain(id);
});
