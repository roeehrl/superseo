/**
 * The cloud broker (25 sections 2 and 3): `node src/main.ts`. This is its composition root: the environment is read
 * here and nowhere else, and only here are the real clock, network and programs put together.
 */
import { lookup } from 'node:dns/promises';
import { systemClock } from '@superseo/api-contract/primitives';
import { createBroker } from './broker.ts';
import { overTheNetwork } from './chrome/proxy.ts';
import { ConfigError, readBrokerConfig } from './config.ts';
import { createFilesFetch } from './files-fetch.ts';
import { createHealthServer } from './health.ts';
import { createLog } from './log.ts';
import { problemsOfMachine, programsWith } from './machine.ts';
import { createCloudPlace } from './place/cloud.ts';
import { openSocket } from './socket.ts';

function readConfigOrStop() {
  try {
    return readBrokerConfig(process.env);
  } catch (error) {
    if (!(error instanceof ConfigError)) throw error;
    process.stderr.write(`${error.message}\n`);
    process.exit(1);
  }
}

const config = readConfigOrStop();
const { release, profiles, work } = config;
const log = createLog({ level: config.level, clock: systemClock, fields: { program: 'broker', release } });
const programs = programsWith(config.chromium);
const problems = await problemsOfMachine({ programs, work, volume: profiles });
if (problems.length > 0) {
  for (const problem of problems) process.stderr.write(`${problem}\n`);
  process.exit(1);
}

const broker = await createBroker({
  place: createCloudPlace({
    identity: config.identity,
    sealing: config.sealing,
    pass_keys: config.pass_keys,
    profiles,
    release,
    log,
  }),
  origin: config.origin,
  socket: openSocket,
  programs,
  reach: overTheNetwork(async (host) => (await lookup(host, { all: true })).map(({ address }) => address)),
  fetch: createFilesFetch({ host: config.files_host }),
  clock: systemClock,
  pace: systemClock,
  log,
  sessions_most: config.sessions_most,
  work,
  volume: profiles,
});
const health = createHealthServer({ vitals: broker.vitals, release, log });
health.listen(config.port, '0.0.0.0');

let isTold = false;
for (const signal of ['SIGTERM', 'SIGINT'] as const) {
  process.on(signal, () => {
    // The second time somebody means it: the sessions close now, still with their write-back.
    void broker.stop(isTold ? 0 : undefined).catch((error: unknown) => log.error({ error }, 'The stop'));
    isTold = true;
  });
}
const end = await broker.run();
health.close();
log.info({ end: end.is === 'ended' ? end.why : end.is }, 'The broker has ended');
// Refused, revoked or replaced: a new start would change nothing by itself, and the container says so.
process.exitCode = end.is === 'ended' && end.why === 'stopped' ? 0 : 1;
