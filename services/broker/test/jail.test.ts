/**
 * What a program finds that has broken out of the browser's own sandbox: nothing of this machine but the way to
 * its session's own proxy. Chapter 24 section 10, "Sessions kept apart".
 */

import { spawn } from 'node:child_process';
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { type AddressInfo, createServer } from 'node:net';
import { networkInterfaces } from 'node:os';
import { join } from 'node:path';
import { systemClock } from '@superseo/api-contract/primitives';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { launchBrowser, openDisplay } from '../src/chrome/launch.ts';
import { createProxy } from '../src/chrome/proxy.ts';
import { relayPort } from '../src/chrome/relay.ts';
import { createSite, type Site } from './site.ts';
import { hasJail, programsOf, workDir } from './world.ts';

// Each of them starts a browser in its jail, which only Linux has.
const it = test.runIf(hasJail);

let site: Site;
let work: string;
let programs: string;
const machine = createServer((socket) => void socket.end('the API'));
beforeAll(async () => {
  site = await createSite(() => 'Hello');
  work = await workDir();
  // Not below /tmp, which a jail has for itself.
  programs = mkdtempSync('/var/tmp/broker-jail-');
  await new Promise<void>((resolve) => machine.listen(0, '0.0.0.0', resolve));
});
afterAll(async () => {
  machine.close();
  await site?.close();
  for (const dir of [work, programs]) rmSync(dir, { recursive: true, force: true });
});

/** Stands in the place of the browser, tries what it may not, and writes down what came of it. */
const intruder = `#!${process.execPath}
const net = require('node:net'), http = require('node:http'), fs = require('node:fs'), os = require('node:os');
const [targets, others, relay] = TARGETS;
const reach = (to) => new Promise((resolve) => {
  const socket = net.connect(to);
  const end = (how) => { socket.destroy(); resolve(how); };
  socket.once('connect', () => end('reached'));
  socket.once('error', (error) => end(error.code));
});
const through = (host) => new Promise((resolve) => {
  const asked = http.request({ host: '127.0.0.1', port: relay, method: 'CONNECT', path: host + ':443' });
  asked.once('connect', (answer) => resolve(answer.statusCode));
  asked.once('error', (error) => resolve(error.code));
  asked.end();
});
(async () => {
  const found = {
    machine: await Promise.all(targets.map(reach)),
    others: others.map((path) => fs.existsSync(path)),
    interfaces: Object.keys(os.networkInterfaces()),
    public_site: await through('forum.example'),
    private_site: await through('10.0.0.5'),
  };
  fs.writeFileSync(process.env.HOME + '/found.json', JSON.stringify(found));
  process.exit(0);
})();
`;

it('has a display that no other session has, also when several start in the same moment', async () => {
  const { xvfb } = programsOf(site);
  const opened = await Promise.all([1, 2, 3, 4].map(() => openDisplay(xvfb)));
  const numbers = opened.map(({ number }) => number);
  expect(new Set(numbers).size, numbers.join(', ')).toBe(4);
  const [first, ...others] = opened;
  const isOver = new Promise((resolve) => first?.process.once('exit', resolve));
  first?.process.kill('SIGKILL');
  await isOver;
  expect(others.map(({ process }) => process.exitCode ?? process.signalCode)).toEqual([null, null, null]);
  // A display of another program is left alone, and a number that is free again is taken again.
  const foreign = spawn(xvfb, [`:${first?.number}`, '-displayfd', '3', '-nolisten', 'tcp'], {
    stdio: ['ignore', 'ignore', 'ignore', 'pipe'],
  });
  await new Promise((resolve) => foreign.stdio[3]?.once('data', resolve));
  const next = await openDisplay(xvfb);
  const running = [foreign, next.process, ...others.map(({ process }) => process)];
  for (const one of running) one.kill('SIGKILL');
  expect(numbers).not.toContain(next.number);
});

it('reaches neither this machine nor its network nor the proxy of another session', async () => {
  const { reach } = site;
  const proxyOf = (name: string) =>
    createProxy({ reach, platform_hosts: [], pace: systemClock, path: join(work, name) });
  const [proxy, other] = [await proxyOf('one.sock'), await proxyOf('two.sock')];
  const { port } = machine.address() as AddressInfo;
  const own = Object.values(networkInterfaces())
    .flat()
    .map((one) => one?.address ?? '')
    .filter((address) => /^[0-9.]+$/.test(address));
  expect(own).toContain('127.0.0.1');
  const targets = own.map((host) => ({ host, port }));
  const chromium = join(programs, 'intruder');
  const given = JSON.stringify([targets, [other.path, proxy.path], relayPort]);
  writeFileSync(
    chromium,
    intruder.replace('TARGETS', () => given),
  );
  chmodSync(chromium, 0o755);
  const dir = join(work, 'session');
  const launch = { dir, allow_list: ['forum.example'], proxy: proxy.path, slot: 0 };
  // It is no browser, so the launch fails, and what it found is in its home.
  await expect(launchBrowser({ ...programsOf(site), chromium }, launch, systemClock)).rejects.toThrow();
  expect(existsSync(join(dir, 'home', 'found.json'))).toBe(true);
  expect(JSON.parse(readFileSync(join(dir, 'home', 'found.json'), 'utf8'))).toEqual({
    machine: targets
      .map(() => 'ECONNREFUSED')
      .map((code, at) => (own[at] === '127.0.0.1' ? code : 'ENETUNREACH')),
    others: [false, false],
    interfaces: ['lo'],
    public_site: 200,
    private_site: 403,
  });
  await Promise.all([proxy.close(), other.close()]);
});
