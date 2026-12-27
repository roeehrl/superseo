/**
 * The program of the runner image, and its composition root:
 *
 *   node runner.js           runs, until it is told to stop
 *   node runner.js enroll    asks for the one-time code and enrols the machine
 *   node runner.js status    says how it stands, for the person at the machine
 *   node runner.js health    ends with 0 while it is connected, for the container
 */
import { randomUUID } from 'node:crypto';
import { lookup } from 'node:dns/promises';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { systemClock } from '@superseo/api-contract/primitives';
import { overTheNetwork } from '../chrome/proxy.ts';
import { ConfigError } from '../config.ts';
import { createFilesFetch } from '../files-fetch.ts';
import { createLog } from '../log.ts';
import { programsWith } from '../machine.ts';
import { openSocket } from '../socket.ts';
import { readRunnerConfig } from './config.ts';
import { enroll, NotEnrolledError } from './enroll.ts';
import { createIdentityStore, IdentityError } from './identity.ts';
import { ownRelease, readReleaseKeysIn, UnsignedReleaseError } from './release.ts';
import { createRunner } from './runner.ts';
import { checkItself } from './self-check.ts';
import { sitesIn } from './sites.ts';

const say = (text: string) => void process.stdout.write(`${text}\n`);

async function main(command: string): Promise<number> {
  const config = readRunnerConfig(process.env);
  const { folders, release, work, port } = config;
  const statusAt = `http://127.0.0.1:${port}/status`;
  const store = createIdentityStore(folders.keys);

  if (command === 'health') {
    const status = (await (await fetch(statusAt)).json()) as {
      connected: boolean;
      label: string | null;
    };
    // A machine that nobody enrolled does all it can: it waits.
    return status.connected || status.label === null ? 0 : 1;
  }
  const { version, ...signed } = ownRelease({
    folder: folders.release,
    release,
    digest: config.digest,
  });
  const about = { image_kind: config.image_kind, version, ...signed };

  if (command === 'status') {
    const status = (await (await fetch(statusAt)).json()) as Record<string, unknown>;
    const { hosts, wrong } = sitesIn(folders.config);
    say(`Name       ${status.label ?? 'not enrolled'}`);
    say(`Connected  ${status.connected ? 'yes' : 'no'}`);
    say(
      `Release    ${version}${signed.release_key_id === null ? '' : `, signed with ${signed.release_key_id}`}`,
    );
    say(`Sessions   ${status.sessions}`);
    say(`Sites      ${hosts.join(', ') || 'none: this machine opens nothing until sites.txt names one'}`);
    if (wrong.length > 0) say(`           Not read: line ${wrong.join(', ')} of sites.txt`);
    if (typeof status.trouble === 'string') say(status.trouble);
    return 0;
  }
  if (command === 'enroll') {
    const line = createInterface({ input: process.stdin, output: process.stdout });
    const code = await line.question('The one-time code from Accounts: ');
    line.close();
    const { origin } = config;
    const clock = systemClock;
    const { label } = await enroll({
      store,
      code,
      origin,
      socket: openSocket,
      about,
      clock,
      newId: randomUUID,
    });
    say(`Enrolled as "${label}". It connects within a few seconds.`);
    if (sitesIn(folders.config).hosts.length === 0) {
      say('It opens no site yet. Name each one with: superseo-runner sites add <host>');
    }
    return 0;
  }
  if (command !== 'run') {
    say('Commands: run, enroll, status, health');
    return 2;
  }

  const log = createLog({ level: config.level, clock: systemClock, fields: { program: 'runner', release } });
  const programs = programsWith(config.chromium);
  const problems = await checkItself({ programs, work, volume: folders.data, pace: systemClock });
  if (problems.length > 0) {
    for (const problem of problems) process.stderr.write(`${problem}\n`);
    return 1;
  }
  const runner = createRunner({
    store,
    about,
    keys: readReleaseKeysIn(join(folders.release, 'keys')),
    folders,
    origin: config.origin,
    socket: openSocket,
    programs,
    reach: overTheNetwork(async (host) => (await lookup(host, { all: true })).map(({ address }) => address)),
    fetch: createFilesFetch({ host: config.files_host }),
    machine: systemClock,
    log,
    sessions_most: config.sessions_most,
    work,
  });
  // For the container's own health check and for `status`. No other machine reaches it, and no port is opened.
  const server = createServer((_, response) => {
    runner.vitals().then(
      ({ sessions }) =>
        response
          .writeHead(200, { 'content-type': 'application/json' })
          .end(JSON.stringify({ ...runner.status(), release, sessions })),
      () => response.writeHead(503).end(),
    );
  });
  server.listen(port, '127.0.0.1');
  let isTold = false;
  for (const signal of ['SIGTERM', 'SIGINT'] as const) {
    process.on(signal, () => {
      // The second time somebody means it: the sessions close now, still with their write-back.
      void runner.stop(isTold ? 0 : undefined).catch((error: unknown) => log.error({ error }, 'The stop'));
      isTold = true;
    });
  }
  await runner.run();
  server.close();
  log.info({}, 'The runner has ended');
  return 0;
}

try {
  process.exitCode = await main(process.argv[2] ?? 'run');
} catch (error) {
  const isForPerson = [ConfigError, IdentityError, NotEnrolledError, UnsignedReleaseError].some(
    (kind) => error instanceof kind,
  );
  process.stderr.write(
    `${isForPerson || !(error instanceof Error) ? String((error as Error).message) : error.stack}\n`,
  );
  process.exitCode = 1;
}
