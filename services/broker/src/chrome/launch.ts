/**
 * One browser for one session: Chromium with its window on a display of its own, inside a jail of its own. The
 * jail is made of namespaces, so it needs no privilege and gives none: another user, no process of anybody else
 * in sight, no network but the socket of the session's own proxy, and of the machine's files only the programs,
 * read-only, and the session's own directory. Chromium's own sandbox is on inside it (24 section 10, "Sessions
 * kept apart"; 25 section 3).
 */
import { type ChildProcess, spawn } from 'node:child_process';
import { existsSync, realpathSync } from 'node:fs';
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { connect, createServer, type Server } from 'node:net';
import { dirname, join } from 'node:path';
import type { Readable, Writable } from 'node:stream';
import type { Clock } from '@superseo/api-contract/primitives';
import { type Cdp, createCdp } from './cdp.ts';
import { policyOf } from './policy.ts';
import { relayCommand, relayPort } from './relay.ts';

export interface BrowserPrograms {
  /** The full path of Chromium itself, and not of a script around it. */
  readonly chromium: string;
  readonly bubblewrap: string;
  readonly xvfb: string;
  /** Flags for a test, such as the key of its own certificate. The programs give none. */
  readonly more_flags?: readonly string[];
}

export interface Launch {
  /** The session's directory, in memory and its own. */
  readonly dir: string;
  readonly allow_list: readonly string[];
  /** The socket of the session's proxy, a file. Null: the browser reaches nothing. */
  readonly proxy: string | null;
  /** From 0: each place of the broker has another user and another display. */
  readonly slot: number;
}

export interface Browser {
  readonly cdp: Cdp;
  /** Resolves when the browser is gone, whoever ended it. */
  readonly exited: Promise<void>;
  /** The memory of all its processes, in bytes. */
  memory(): Promise<number>;
  /** Closes it as a person does, so that it writes its cookies. Kills it when it does not end in time. */
  close(): Promise<void>;
  kill(): void;
}

/** Where a path of the session's directory stands inside the jail. */
export const homeInJail = '/home/session';
export const profileFolder = 'profile';
export const uploadsFolder = 'uploads';
export const inJail = (folder: string, name: string) => `${homeInJail}/${folder}/${name}`;

export const windowSize = { width: 1280, height: 887 } as const;
const comesUpWithinMs = 45_000;
const closesWithinMs = 15_000;
/** The folders that Chromium, and Chrome for Testing, read their policy from. */
const policyFolders = ['/etc/chromium/policies/managed', '/etc/opt/chrome_for_testing/policies/managed'];
/** Read-only, and only where the machine has them. */
const readable = ['/etc/fonts', '/etc/ssl/certs', '/etc/localtime', '/usr/share', '/usr/lib', '/usr/lib64'];

const proxyInJail = '/run/proxy.sock';

const jailArguments = (
  { dir, slot, proxy }: Launch,
  chromium: string,
  node: string,
  display: string,
): string[] => {
  const user = String(20_001 + slot);
  const bind = (path: string) => (existsSync(path) ? ['--ro-bind', path, path] : []);
  const links = ['/lib', '/lib64', '/bin'].flatMap((path) =>
    existsSync(path) ? ['--ro-bind', realpathSync(path), path] : [],
  );
  return [
    ...['--unshare-user', '--unshare-pid', '--unshare-ipc', '--unshare-uts', '--unshare-cgroup-try'],
    // A page that breaks out of Chromium's own sandbox finds a loopback of its own and nothing on it.
    '--unshare-net',
    ...['--uid', user, '--gid', user, '--hostname', 'browser'],
    ...['--die-with-parent', '--new-session', '--cap-drop', 'ALL', '--clearenv'],
    ...readable.flatMap(bind),
    ...links,
    ...bind(dirname(chromium)),
    ...bind(node),
    ...['--proc', '/proc', '--dev', '/dev', '--tmpfs', '/tmp', '--tmpfs', '/run'],
    ...(proxy === null ? [] : ['--ro-bind', proxy, proxyInJail]),
    ...['--ro-bind', `/tmp/.X11-unix/X${display}`, `/tmp/.X11-unix/X${display}`],
    ...policyFolders.flatMap((folder) => ['--ro-bind', join(dir, 'policy'), folder]),
    ...['--bind', join(dir, 'home'), homeInJail, '--chdir', homeInJail],
    ...['--setenv', 'HOME', homeInJail, '--setenv', 'DISPLAY', `:${display}`],
    ...['--setenv', 'PATH', '/usr/bin:/bin', '--setenv', 'LANG', 'en_US.UTF-8'],
  ];
};

/**
 * Nothing here hides what the browser is: it says that it is driven (24 section 10, "No disguise"). The flags
 * keep it from calling home and from reaching out past the proxy.
 */
const flags: readonly string[] = [
  '--remote-debugging-pipe',
  `--user-data-dir=${homeInJail}/${profileFolder}`,
  '--ozone-platform=x11',
  `--window-size=${windowSize.width},${windowSize.height}`,
  '--window-position=0,0',
  `--proxy-server=http://127.0.0.1:${relayPort}`,
  // Without this the browser goes to the machine's own addresses past the proxy.
  '--proxy-bypass-list=<-loopback>',
  '--disable-quic',
  '--force-webrtc-ip-handling-policy=disable_non_proxied_udp',
  // The key of its cookie file is the one of every Linux without a keyring. The archive is what is encrypted.
  '--password-store=basic',
  '--no-first-run',
  '--no-default-browser-check',
  '--no-service-autorun',
  '--no-pings',
  '--noerrdialogs',
  '--hide-crash-restore-bubble',
  '--disable-background-networking',
  '--disable-component-update',
  '--disable-domain-reliability',
  '--disable-breakpad',
  '--disable-crash-reporter',
  '--disable-extensions',
  '--disable-sync',
  '--disable-print-preview',
  '--disable-gpu',
  // A tab behind another one goes on being drawn, for the recording and the live view.
  '--disable-backgrounding-occluded-windows',
  '--disable-renderer-backgrounding',
  '--disable-features=Translate,MediaRouter,OptimizationHints,InterestFeedContentSuggestions,GlobalMediaControls',
];

/** So many displays are tried. Other programs of the machine may have some. */
const displaysMost = 64;

/**
 * Holds a number for this process, and for no other one of the machine. The X server makes no lock where it is asked
 * to say when it is up, so two that start together take the same number, and one browser would end with the display
 * of the other. A name in the abstract namespace is given once, and is free when its process is gone.
 */
async function claimNumber(number: number): Promise<Server | null> {
  const claim = createServer().unref();
  return new Promise((resolve, reject) => {
    claim.once('error', (error: NodeJS.ErrnoException) => {
      if (error.code === 'EADDRINUSE') resolve(null);
      else reject(error);
    });
    claim.listen(`\0superseo-display-${number}`, () => resolve(claim));
  });
}

/** Another program's server answers there. A new one would take its socket away from under it, and say nothing. */
const isForeign = (number: number): Promise<boolean> =>
  new Promise((resolve) => {
    const socket = connect(`/tmp/.X11-unix/X${number}`);
    const end = (answers: boolean) => {
      socket.destroy();
      resolve(answers);
    };
    socket.once('connect', () => end(true));
    socket.once('error', () => end(false));
  });

/** Starts one there, and answers when it is up. */
async function startDisplay(program: string, number: number): Promise<ChildProcess> {
  const size = `${windowSize.width}x${windowSize.height}x24`;
  const local = ['-nolisten', 'tcp', '-nolisten', 'local', '-noreset'];
  const process = spawn(program, [`:${number}`, '-displayfd', '3', '-screen', '0', size, ...local], {
    stdio: ['ignore', 'ignore', 'ignore', 'pipe'],
  });
  const said = process.stdio[3] as Readable;
  return new Promise((resolve, reject) => {
    said.on('data', (piece) => {
      if (String(piece).includes('\n')) resolve(process);
    });
    process.once('error', () => reject(new Error('The display server could not be started')));
    process.once('exit', () => reject(new Error('The display server ended')));
  });
}

/** Its own X server, with no socket that another jail could reach. Answers the number of the display. */
export async function openDisplay(program: string): Promise<{ number: string; process: ChildProcess }> {
  for (let number = 0; number < displaysMost; number += 1) {
    const claim = await claimNumber(number);
    if (claim === null) continue;
    try {
      if (await isForeign(number)) {
        claim.close();
        continue;
      }
      const process = await startDisplay(program, number);
      process.once('exit', () => claim.close());
      return { number: String(number), process };
    } catch (error) {
      claim.close();
      throw error;
    }
  }
  throw new Error('No number is free for a display');
}

/** Every process under this one, from the table of the kernel. */
async function familyOf(root: number): Promise<number[]> {
  const parents = new Map<number, number>();
  for (const name of await readdir('/proc')) {
    if (!/^\d+$/.test(name)) continue;
    try {
      const stat = await readFile(`/proc/${name}/stat`, 'utf8');
      parents.set(Number(name), Number(stat.slice(stat.lastIndexOf(')') + 2).split(' ')[1]));
    } catch {
      // It ended meanwhile.
    }
  }
  const family = [root];
  for (const parent of family) {
    for (const [child, its] of parents) if (its === parent) family.push(child);
  }
  return family;
}

/** Its share of what several processes hold counts once, where the kernel says so. */
async function memoryOf(pid: number): Promise<number> {
  try {
    const text = await readFile(`/proc/${pid}/smaps_rollup`, 'utf8');
    return Number(/^Pss:\s+(\d+) kB/m.exec(text)?.[1] ?? 0) * 1024;
  } catch {
    try {
      const [, resident = '0', shared = '0'] = (await readFile(`/proc/${pid}/statm`, 'utf8')).split(' ');
      return Math.max(0, Number(resident) - Number(shared)) * 4096;
    } catch {
      return 0;
    }
  }
}

export async function launchBrowser(
  programs: BrowserPrograms,
  launch: Launch,
  pace: Clock,
): Promise<Browser> {
  const { dir } = launch;
  const chromium = realpathSync(programs.chromium);
  const node = realpathSync(process.execPath);
  await mkdir(join(dir, 'policy'), { mode: 0o700, recursive: true });
  await mkdir(join(dir, 'home', uploadsFolder), { mode: 0o700, recursive: true });
  await writeFile(join(dir, 'policy', 'session.json'), JSON.stringify(policyOf(launch.allow_list)));

  const display = await openDisplay(programs.xvfb);
  const child = spawn(
    programs.bubblewrap,
    [
      ...jailArguments(launch, chromium, node, display.number),
      ...relayCommand(node, proxyInJail, chromium, [...flags, ...(programs.more_flags ?? []), 'about:blank']),
    ],
    // What the browser prints may name a page, so it goes nowhere.
    { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'] },
  );
  const cdp = createCdp({ to: child.stdio[3] as Writable, from: child.stdio[4] as Readable, pace });
  const exited = new Promise<void>((resolve) => {
    const end = () => {
      display.process.kill('SIGKILL');
      resolve();
    };
    child.once('exit', end);
    child.once('error', end);
  });
  const kill = () => {
    child.kill('SIGKILL');
  };
  display.process.once('exit', kill);
  try {
    await cdp.send('Browser.getVersion', undefined, null, comesUpWithinMs);
  } catch (error) {
    kill();
    await exited;
    throw error;
  }
  return {
    cdp,
    exited,
    kill,
    async memory() {
      if (child.pid === undefined) return 0;
      const all = await Promise.all((await familyOf(child.pid)).map(memoryOf));
      return all.reduce((sum, bytes) => sum + bytes, 0);
    },
    async close() {
      const over = new AbortController();
      const tooLate = pace.wait(closesWithinMs, over.signal).then(kill, () => {});
      await cdp.send('Browser.close', undefined, null).catch(() => {});
      await exited;
      over.abort();
      await tooLate;
    },
  };
}
