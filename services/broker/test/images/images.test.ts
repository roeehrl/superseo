/**
 * The two images as they run (25 sections 3 and 6): without privileges, in a network of this test that leads nowhere
 * else, against the real API and pages of this machine. The runner is installed, enrolled, updated and revoked with
 * the scripts a person uses, from a registry of this test.
 */
import { execFile } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { connect, createServer, type Server } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { sealTo } from '@superseo/api/secrets/broker';
import { codonic } from '@superseo/api/testing';
import { createLiveApp, endAll, type LiveApp, signedInAt, signInAgain } from '@superseo/api/testing/browser';
import { systemClock } from '@superseo/api-contract/primitives';
import { buildTask } from '@superseo/testing/builders/plans';
import { buildProduct } from '@superseo/testing/builders/product';
import { buildAccount, buildVenue } from '@superseo/testing/builders/venue';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { letTimePass } from '../runner-world.ts';
import { type Answer, createSite, type Site } from '../site.ts';
import { until } from '../world.ts';

// It answers on the gateway of a network of Docker, which is this machine only where Docker needs no virtual one.
const it = test.runIf(process.platform === 'linux');

const root = resolve(import.meta.dirname, '../../../..');
const infra = join(root, 'infra/runner');
const org_id = codonic.id;
const host = 'forum.example';
const origin = `https://${host}`;
/** The address of the fake file store, which this test answers itself. */
const fileStore = 'account.r2.cloudflarestorage.com';
/** A public range, because the way out of a browser refuses private addresses. No packet leaves this network. */
const net = { name: 'superseo-test-images', subnet: '93.184.215.0/24', gateway: '93.184.215.1' };
const images = { broker: 'superseo-test/broker:images', runner: 'superseo-test/runner:images' };
const commit = 'a'.repeat(40);

interface Ran {
  readonly code: number;
  readonly said: string;
}
function tryRun(
  program: string,
  args: readonly string[],
  options: { env?: object; input?: string; timeoutMs?: number } = {},
) {
  return new Promise<Ran>((done) => {
    const env = { ...process.env, ...options.env };
    const child = execFile(
      program,
      args,
      {
        env,
        maxBuffer: 64 * 1024 * 1024,
        ...(options.timeoutMs === undefined ? {} : { timeout: options.timeoutMs }),
      },
      (error, stdout, stderr) =>
        done({
          code: error === null ? 0 : typeof error.code === 'number' ? error.code : 1,
          said: stdout + stderr,
        }),
    );
    // Most of them read nothing, and are over before this is written.
    child.stdin?.on('error', () => {}).end(options.input ?? '');
  });
}
async function run(...given: Parameters<typeof tryRun>): Promise<string> {
  const { code, said } = await tryRun(...given);
  if (code !== 0)
    throw new Error(`${given[0]} ${given[1].join(' ')} ended with ${code}\n${said.slice(-4_000)}`);
  return said.trim();
}
const docker = (...args: string[]) => run('docker', args);
async function dockerWithRetry(args: string[], timeoutMs = 300_000): Promise<string> {
  const first = await tryRun('docker', args, { timeoutMs });
  if (first.code === 0) return first.said.trim();
  return run('docker', args, { timeoutMs });
}

let live: LiveApp;
let site: Site;
let dir: string;
let registry: string;
let stopTime: () => void = () => {};
const relays: Server[] = [];

/** A port of the network's gateway, which is this machine, that leads to one of 127.0.0.1. */
async function relay(from: number, to: number): Promise<void> {
  const server = createServer((socket) => {
    const other = connect(to, '127.0.0.1');
    socket.pipe(other).pipe(socket);
    socket.on('error', () => other.destroy());
    other.on('error', () => socket.destroy());
  });
  await new Promise<void>((done) => server.listen(from, net.gateway, done));
  relays.push(server);
}

async function removeAll(): Promise<void> {
  for (const filter of [`label=com.docker.compose.project=${net.name}`, `network=${net.name}`]) {
    const found = (await docker('ps', '--all', '--quiet', '--filter', filter)).split('\n').filter(Boolean);
    if (found.length > 0) await docker('rm', '--force', '--volumes', ...found);
  }
  await tryRun('docker', ['rm', '--force', '--volumes', `${net.name}-registry`]);
  await tryRun('docker', ['volume', 'rm', '--force', `${net.name}_keys`, `${net.name}_data`]);
  await tryRun('docker', ['network', 'rm', net.name]);
  const tags = (await docker('images', '--format', '{{.Repository}}:{{.Tag}}@{{.Digest}}'))
    .split('\n')
    .filter((name) => name.startsWith('superseo-test/') || /^localhost:\d+\/superseo-test-runner/.test(name));
  for (const name of tags) {
    const [, tagged = '', digest = ''] = /^(.+?)@(.*)$/.exec(name) ?? [];
    const repository = tagged.replace(/:[^:/]*$/, '');
    await tryRun('docker', [
      'image',
      'rm',
      '--force',
      tagged.endsWith('<none>') ? `${repository}@${digest}` : tagged,
    ]);
  }
}

beforeAll(async () => {
  await removeAll();
  dir = mkdtempSync(join(tmpdir(), 'superseo-images-'));
  const behindProxy = process.env.BUILD_CA;
  const nimerpaySecret = process.env.NIMERPAY_REPOSITORY_KEY
    ? ['--secret', 'id=nimerpay,env=NIMERPAY_REPOSITORY_KEY']
    : process.env.NIMERPAY_REPOSITORY_KEY_FILE
      ? ['--secret', `id=nimerpay,src=${process.env.NIMERPAY_REPOSITORY_KEY_FILE}`]
      : [];
  for (const target of ['broker', 'runner'] as const) {
    await dockerWithRetry([
      ...['build', '--file', join(root, 'services/broker/Dockerfile'), '--target', target],
      ...(behindProxy === undefined ? [] : ['--network', 'host', '--secret', `id=ca,src=${behindProxy}`]),
      ...nimerpaySecret,
      ...['--tag', images[target], root],
    ]);
  }
  await docker(
    'network',
    'create',
    '--internal',
    `--subnet=${net.subnet}`,
    `--gateway=${net.gateway}`,
    net.name,
  );
  await dockerWithRetry(['pull', '--quiet', 'registry:2'], 120_000);
  await docker(
    'run',
    '--detach',
    '--name',
    `${net.name}-registry`,
    '--publish',
    '127.0.0.1::5000',
    'registry:2',
  );
  registry = (await docker('port', `${net.name}-registry`, '5000')).replace('127.0.0.1', 'localhost');

  live = await createLiveApp();
  // The machines have the time of today.
  live.app.clock.set(systemClock.now());
  stopTime = letTimePass(live.app.clock);
  site = await createSite(async ({ host: name, path, method, cookie, body }): Promise<Answer | string> => {
    if (name === fileStore) {
      const stored = await live.app.fakes.files.fetch(`https://${name}${path}`, {
        method,
        body: Buffer.from(body, 'latin1'),
        headers: { 'content-type': 'video/webm', 'content-length': String(body.length) },
      });
      return { status: stored.status, headers: { 'content-type': 'text/plain' } };
    }
    if (path === '/login' && method === 'POST') {
      const isRight = new URLSearchParams(body).get('p') === 'correct horse';
      const cookies = { 'set-cookie': 'sid=in; Path=/; Max-Age=864000; HttpOnly; Secure' };
      return { status: 303, headers: { location: '/', ...(isRight ? cookies : {}) } };
    }
    if (path === '/login') {
      return '<title>Log in</title><h1>Log in</h1><form action="/login" method="post"><label>Password <input name="p" type="password"></label><button>Log in</button></form>';
    }
    return cookie.includes('sid=in')
      ? '<title>The forum</title><h1>Welcome back</h1><a href="/logout">Log out</a>'
      : '<title>The forum</title><h1>The forum</h1><a href="/login">Log in</a>';
  });
  await relay(443, site.ports.secure);
  await relay(8080, Number(new URL(live.origin).port));
  writeFileSync(join(dir, 'site.pem'), site.certificate);
  // The browser of the image, which takes the certificate of this test's own site and no other.
  writeFileSync(
    join(dir, 'chromium-of-test'),
    `#!/bin/sh\nexec /usr/lib/chromium/chromium ${site.flags.join(' ')} "$@"\n`,
    { mode: 0o755 },
  );
});
afterAll(async () => {
  stopTime();
  for (const server of relays) server.close();
  await removeAll();
  await live?.close();
  await site?.close();
  rmSync(dir, { recursive: true, force: true });
});

const session = (id: string) => live.app.find('browser_sessions', id);
const inState = (id: string, state: string, container: string) =>
  until(async () => (await session(id))?.state === state, `The session is not ${state}`, 90_000).catch(
    async (error: Error) => {
      const row = await session(id);
      const { said } = await tryRun('docker', ['logs', '--tail', '40', container]);
      const asked = await live.app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
        trx.selectFrom('handoffs').select(['reason', 'detail']).where('session_id', '=', id).execute(),
      );
      const pages = site.asked.slice(-8).map(({ method, path }) => `${method} ${path}`);
      const why = `${row?.state} (${row?.end_reason}) ${JSON.stringify(asked)} after ${pages.join(', ')}`;
      throw new Error(`${error.message}, but ${why}\n${said}`);
    },
  );

describe('the image of the broker', () => {
  it('runs a session over a page without a privilege, and stops as it should', async () => {
    const name = `${net.name}-broker`;
    for (const [file, { private_key }] of Object.entries(live.cloud)) {
      writeFileSync(join(dir, file), Buffer.from(private_key).toString('base64'), { mode: 0o644 });
    }
    const passKeys = live.app.main.api.ports.secrets.passPublicKeys();
    await docker(
      ...['run', '--detach', '--init', '--name', name, '--network', net.name],
      ...['--add-host', `api:${net.gateway}`, '--add-host', `${host}:${net.gateway}`],
      ...['--add-host', `${fileStore}:${net.gateway}`],
      ...['--read-only', '--cap-drop', 'ALL', '--security-opt', 'no-new-privileges'],
      ...['--security-opt', `seccomp=${join(infra, 'seccomp.json')}`],
      ...['--security-opt', 'systempaths=unconfined', '--security-opt', 'apparmor=unconfined'],
      ...['--tmpfs', '/tmp:mode=1777', '--tmpfs', '/work:mode=0700,uid=10001,gid=10001'],
      ...['--memory', '3g', '--stop-timeout', '330'],
      ...['--volume', `${join(dir, 'identity')}:/run/keys/identity:ro`],
      ...['--volume', `${join(dir, 'sealing')}:/run/keys/sealing:ro`],
      ...['--volume', `${join(dir, 'site.pem')}:/run/site.pem:ro`],
      ...['--volume', `${join(dir, 'chromium-of-test')}:/usr/lib/chromium/chromium-of-test:ro`],
      ...['--env', 'RUNNER_ORIGIN=http://api:8080', '--env', 'NODE_EXTRA_CA_CERTS=/run/site.pem'],
      ...['--env', `BROKER_PASS_KEYS=${passKeys.map(({ public_key }) => public_key).join(',')}`],
      ...['--env', 'BROKER_IDENTITY_KEY_FILE=/run/keys/identity'],
      ...['--env', 'BROKER_SEALING_KEY_FILE=/run/keys/sealing'],
      ...['--env', 'BROKER_CHROMIUM=/usr/lib/chromium/chromium-of-test', images.broker],
    );
    const health = () => docker('inspect', '--format', '{{.State.Health.Status}}', name);
    await until(async () => (await health()) === 'healthy', 'The broker is not healthy', 90_000).catch(
      async (error: Error) => {
        throw new Error(`${error.message}\n${await docker('logs', name)}`);
      },
    );
    expect(await docker('exec', name, 'id', '-u')).toBe('10001');

    const { build } = live.app;
    const venue = await buildVenue(build, { hosts: [host], url: `${origin}/` });
    const product = await buildProduct(build, { org_id });
    const task = await buildTask(build, {
      org_id,
      product_id: product.id,
      venue_id: venue.id,
      kind: 'communities.directory_submission',
      state: 'preparing',
    });
    const { member } = live.app.as;
    const { id } = await member.ok('browser.session_open', { task_id: task.id });
    await live.port.wake(org_id);
    await inState(id, 'running', name);
    const seen = await member.call('browser.read', { session_id: id, url: `${origin}/` });
    expect(seen).toMatchObject({ data: { url: `${origin}/`, wall: null } });
    const picture = await member.ok('browser.frame_get', { session_id: id });
    expect(Buffer.from(picture.base64, 'base64').length).toBeGreaterThan(2_000);
    await member.ok('browser.session_close', { session_id: id });
    await live.port.wake(org_id);
    await inState(id, 'stopped', name);
    const [film] = await live.app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
      trx.selectFrom('recordings').selectAll().where('session_id', '=', id).execute(),
    );
    expect(film).toMatchObject({ state: 'stored', place: 'cloud' });
    expect(Number(film?.size_bytes)).toBeGreaterThan(1_000);

    await docker('stop', name);
    expect(await docker('inspect', '--format', '{{.State.ExitCode}}', name)).toBe('0');
    await endAll(live);
  });
});

describe('the image of the runner', () => {
  const home = () => join(dir, 'home');
  const container = () =>
    docker('ps', '--all', '--quiet', '--filter', `label=com.docker.compose.project=${net.name}`);
  const env = () => ({
    PATH: `${join(dir, 'bin')}:${process.env.PATH}`,
    RUNNER_PROJECT: net.name,
    SUPERSEO_RUNNER_HOME: home(),
    SUPERSEO_RUNNER_LINK: join(dir, 'bin', 'superseo-runner'),
    SUPERSEO_RUNNER_UNITS: join(dir, 'units'),
    SUPERSEO_RUNNER_HEALTHY_WITHIN: '120',
    SUPERSEO_RELEASE_KEYS: join(dir, 'secret'),
    SUPERSEO_RELEASE_PUBLIC_KEYS: join(dir, 'keys'),
    SUPERSEO_RELEASE_KEY_PLAIN: 'yes',
  });
  const manage = (args: string[], input?: string) =>
    tryRun(join(dir, 'bin', 'superseo-runner'), args, {
      env: env(),
      ...(input === undefined ? {} : { input }),
    });

  /** A release: the image with the key of this test, pushed and signed. */
  async function release(version: string, isBroken = false) {
    const context = join(dir, `image-${version}`);
    mkdirSync(context);
    // The network of this test instead of one of its own, and the browser that takes the test's certificate.
    const compose = readFileSync(join(infra, 'compose.yml'), 'utf8')
      .replace(
        '    environment:\n',
        `    extra_hosts: ['api:${net.gateway}', '${host}:${net.gateway}']\n    environment:\n`,
      )
      .concat(`\nnetworks:\n  default:\n    name: ${net.name}\n    external: true\n`);
    writeFileSync(join(context, 'compose.yml'), compose);
    writeFileSync(join(context, '2027-1.pem'), readFileSync(join(dir, 'keys', '2027-1.pem')));
    writeFileSync(join(context, 'chromium-of-test'), readFileSync(join(dir, 'chromium-of-test')));
    writeFileSync(
      join(context, 'Dockerfile'),
      [
        `FROM ${images.runner}`,
        `ENV RELEASE=${version} RUNNER_CHROMIUM=${isBroken ? '/usr/bin/false' : '/usr/lib/chromium/chromium-of-test'}`,
        'COPY compose.yml /opt/superseo-runner/compose.yml',
        'COPY 2027-1.pem /opt/superseo-runner/keys/2027-1.pem',
        'COPY --chmod=0755 chromium-of-test /usr/lib/chromium/chromium-of-test',
      ].join('\n'),
    );
    const image = `${registry}/superseo-test-runner:${version}`;
    await docker('build', '--tag', image, context);
    await docker('push', '--quiet', image);
    const out = join(dir, `release-${version}`);
    await run('bash', [join(infra, 'sign.sh'), 'sign', version, commit, image, '--out', out], { env: env() });
    return { out, publish: JSON.parse(readFileSync(join(out, 'publish.json'), 'utf8')) };
  }

  it('installs, enrols, works, updates, goes back, refuses, and is empty after its revocation', async () => {
    mkdirSync(join(dir, 'bin'));
    mkdirSync(join(dir, 'units'));
    // The timer of a real machine is systemd's. Here the test is the timer.
    writeFileSync(join(dir, 'bin', 'systemctl'), '#!/bin/sh\nexit 0\n', { mode: 0o755 });
    await run('bash', [join(infra, 'sign.sh'), 'new-key', '2027-1'], { env: env() });
    const first = await release('1.0.0');

    /* ------------------------------------------------------------------------ installed and enrolled */

    const install = [
      'install',
      '--origin',
      'http://api:8080',
      '--repository',
      `${registry}/superseo-test-runner`,
    ];
    const kit = join(first.out, 'install', 'superseo-runner');
    expect(await tryRun('bash', [kit, ...install], { env: env() })).toMatchObject({ code: 0 });
    expect((await manage(['status'])).said).toContain('not enrolled');
    expect((await manage(['sites', 'add', host])).code).toBe(0);
    const id = await container();
    const [about] = JSON.parse(await docker('inspect', id));
    expect(about.HostConfig).toMatchObject({
      Privileged: false,
      ReadonlyRootfs: true,
      CapDrop: ['ALL'],
      PortBindings: {},
    });
    expect(about.Config.User).toBe('10001:10001');

    const { app } = live;
    await signInAgain(live);
    const { runner, code } = await app.as.admin.ok('runner.enroll_start', { label: 'The Mac mini' });
    expect(await manage(['enroll'], `${code}\n`)).toMatchObject({
      code: 0,
      said: expect.stringContaining('Enrolled as "The Mac mini"'),
    });
    const isConnected = async () => (await manage(['status'])).said.includes('Connected  yes');
    await until(isConnected, 'The runner is not connected', 60_000);
    expect(await app.find('runners', runner.id)).toMatchObject({
      state: 'enrolled',
      version: '1.0.0',
      signature_ok: true,
    });

    /* ------------------------------------------------------------------------ a session, signed in from its vault */

    const venue = await buildVenue(app.build, { hosts: [host], url: `${origin}/` });
    const product = await buildProduct(app.build, { org_id });
    const account = await buildAccount(app.build, { org_id, venue_id: venue.id });
    const profile = await signedInAt(live, account.id, runner.id);
    await app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
      trx.updateTable('browser_profiles').set({ revision: 0 }).where('id', '=', profile.id).execute(),
    );
    const what = { account_id: account.id, kind: 'password' as const, origin };
    const { sealing_key } = (await app.find('runners', runner.id)) ?? {};
    const sealed = await sealTo(new Uint8Array(sealing_key ?? []), 'correct horse', { org_id, ...what });
    await app.as.admin.ok('browser.vault_set', {
      ...what,
      label: 'The forum',
      at: { place: 'runner', runner_id: runner.id },
      sealed: Buffer.from(sealed).toString('base64'),
    });
    const work = async () => {
      const task = await buildTask(app.build, {
        org_id,
        product_id: product.id,
        venue_id: venue.id,
        account_id: account.id,
        kind: 'communities.community_post',
        state: 'preparing',
        route: 'browser',
      });
      const opened = await app.as.member.ok('browser.session_open', {
        task_id: task.id,
        account_id: account.id,
      });
      await live.port.wake(org_id);
      await inState(opened.id, 'running', await container());
      const seen = await app.as.member.call('browser.read', { session_id: opened.id, url: `${origin}/` });
      expect(JSON.stringify(seen)).toContain('Welcome back');
      await app.as.member.ok('browser.session_close', { session_id: opened.id });
      await live.port.wake(org_id);
      await inState(opened.id, 'stopped', await container());
    };
    await work();
    const kept = await docker('exec', id, 'find', '/data', '/keys', '-type', 'f');
    expect(kept).toContain(`/data/profiles/${profile.id}.profile`);
    expect(kept).toMatch(/\/data\/recordings\/.+\.webm/);
    expect(await docker('logs', id)).not.toContain('correct horse');

    /* ------------------------------------------------------------------------ releases */

    const offer = ({ version, images: signed, signature, signing_key_id }: (typeof first)['publish']) =>
      live.port.brokers.ask(`runner:${runner.id}`, 'update', {
        version,
        images: signed,
        signature,
        signing_key_id,
      });
    const second = await release('1.1.0');
    const unsigned = { ...second.publish, signature: Buffer.alloc(64).toString('base64') };
    await expect(offer(unsigned)).rejects.toThrow('does not check');
    // Nor does the updater take it when the container itself is the one that lies.
    const text = readFileSync(join(second.out, 'runner.release'), 'utf8');
    const offered = join(home(), 'offers', 'next.release');
    writeFileSync(offered, text.replace(/signature .*/, `signature ${unsigned.signature}`));
    expect(await manage(['tick'])).toMatchObject({ code: 1, said: expect.stringContaining('was refused') });
    expect(await container()).toBe(id);
    // And the image does not start with a signature that is for another one.
    const swapped = join(home(), 'releases/1.0.0');
    const alone = await tryRun('docker', [
      ...['run', '--rm', '--network', 'none', '--volume', `${swapped}:/release:ro`],
      ...[
        '--env',
        'RUNNER_ORIGIN=http://api:8080',
        '--env',
        `RUNNER_DIGEST=${second.publish.images.container}`,
      ],
      `${registry}/superseo-test-runner:1.1.0`,
    ]);
    expect(alone).toMatchObject({ code: 1, said: expect.stringContaining('This release is not started') });

    const isOffered = () => tryRun('test', ['-f', offered]).then((ran) => ran.code === 0);
    const handedOut = () =>
      until(isOffered, 'The release was not handed out', 60_000).catch(async (error: Error) => {
        throw new Error(`${error.message}\n${await docker('logs', '--tail', '30', await container())}`);
      });
    await offer(second.publish);
    await handedOut();
    expect(await manage(['tick'])).toMatchObject({
      code: 0,
      said: expect.stringContaining('Release 1.1.0 runs'),
    });
    const says = (values: object) =>
      until(
        async () => {
          const { last_update } = (await app.find('runners', runner.id)) ?? {};
          return Object.entries(values).every(([key, value]) => (last_update as never)?.[key] === value);
        },
        `The app does not show ${JSON.stringify(values)}`,
        60_000,
      );
    await says({ version: '1.1.0', stayed: true });
    expect(await app.find('runners', runner.id)).toMatchObject({ version: '1.1.0', signature_ok: true });
    // The volumes went with it: the sign-in is still there.
    const posts = site.asked.filter(({ method }) => method === 'POST').length;
    await work();
    expect(site.asked.filter(({ method }) => method === 'POST')).toHaveLength(posts);

    const third = await release('1.2.0', true);
    await offer(third.publish);
    await handedOut();
    expect(await manage(['tick'])).toMatchObject({
      code: 1,
      said: expect.stringContaining('Release 1.1.0 runs again'),
    });
    await until(isConnected, 'The release before is not connected', 60_000);
    await says({ version: '1.2.0', stayed: false, back_to: '1.1.0' });

    /* ------------------------------------------------------------------------ the end */

    await signInAgain(live);
    await app.as.admin.ok('runner.revoke', { runner_id: runner.id });
    await live.port.wake(org_id);
    await until(async () => (await manage(['status'])).said.includes('not enrolled'), 'Not revoked', 60_000);
    const left = await docker('exec', await container(), 'find', '/data', '/keys', '/work', '-type', 'f');
    expect(left.split('\n').filter((file) => file !== '' && file !== '/data/live.json')).toEqual([]);
    expect(await manage(['enroll'], `${code}\n`)).toMatchObject({
      code: 1,
      said: expect.stringContaining('used already'),
    });

    expect(await manage(['remove', '--yes'])).toMatchObject({ code: 0 });
    expect(await container()).toBe('');
    expect(await docker('volume', 'ls', '--quiet', '--filter', `name=${net.name}`)).toBe('');
  });
});
