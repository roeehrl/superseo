/**
 * The runner: the broker of `broker.ts` on a person's machine (24 section 11). It waits until the machine is
 * enrolled, keeps its one line to the platform, and starts over when the platform has revoked it. It ends only when
 * it is told to, so that what is wrong stands in its log and in `superseo-runner status`, and not in a loop of
 * starts.
 */
import { join } from 'node:path';
import type { Clock } from '@superseo/api-contract/primitives';
import type { LinkState, MachineAbout } from '@superseo/browser-protocol';
import { type Broker, type BrokerParts, createBroker } from '../broker.ts';
import { newCounts, readMemory, type Vitals } from '../health.ts';
import type { Measured } from '../place/place.ts';
import { empty } from './files.ts';
import type { EnrolledAs, IdentityStore } from './identity.ts';
import { createRunnerPlace } from './place.ts';
import { createRecordings } from './recordings.ts';
import type { ReleaseKeys } from './release.ts';
import { createPlatformClock, createWatch } from './time.ts';
import { createUpdates } from './updates.ts';
import { createVault } from './vault.ts';

export interface RunnerParts
  extends Pick<
    BrokerParts,
    'origin' | 'socket' | 'programs' | 'reach' | 'fetch' | 'log' | 'sessions_most' | 'work' | 'random'
  > {
  readonly store: IdentityStore;
  readonly about: Omit<MachineAbout, Measured | 'last_update'>;
  readonly keys: ReleaseKeys;
  readonly folders: { readonly data: string; readonly config: string; offers: string; results: string };
  /** The machine's own time. The platform's is made of it. */
  readonly machine: Clock;
}

const looksForKeysMs = 2_000;
const looksForNewsMs = 5_000;
const cleansEveryMs = 60 * 60_000;
/** After an end that a new try does not mend by itself. */
const triesAgainMs = 5 * 60_000;

const whatEnded: Partial<Record<Extract<LinkState, { is: 'ended' }>['why'], string>> = {
  replaced: 'Another machine has these keys and is connected in its place. Two may not have the same.',
  sealing_key_changed:
    'The keys of this machine are not those that were enrolled. Revoke it on Accounts, remove it here, and enrol it again.',
  unknown_key: 'The platform does not know this machine any more. Remove it here, and enrol it again.',
  version: 'The platform speaks another version of the protocol. Install the newest release by hand.',
};

export function createRunner(parts: RunnerParts) {
  const { store, log, machine, folders, work } = parts;
  const time = createPlatformClock(machine);
  const { clock } = time;
  const watch = createWatch(machine, (ms) =>
    log.warn({ minutes: Math.round(ms / 60_000) }, 'This machine was asleep. Set it not to sleep.'),
  );
  const recordings = createRecordings(join(folders.data, 'recordings'), clock);
  const updates = createUpdates({
    version: parts.about.version,
    keys: parts.keys,
    offers: folders.offers,
    results: folders.results,
    data: folders.data,
    clock,
    log,
  });
  const stopped = new AbortController();
  let broker: Broker | null = null;
  let runner: EnrolledAs | null = null;
  let trouble: string | null = null;

  async function wipe(): Promise<void> {
    // The keys first: without them the rest cannot be opened, whatever happens to it.
    await store.forget();
    await Promise.all([empty(folders.data), empty(work)]);
    log.warn({}, 'This machine was revoked. Its keys, sign-ins, secrets and recordings are deleted.');
  }

  /** From the dial-in to the end of the line. */
  async function serve(): Promise<Extract<LinkState, { is: 'ended' }>['why'] | null> {
    const identity = store.read();
    if (identity === null || identity.runner === null) return null;
    const as = identity.runner;
    runner = as;
    let isOver = false;
    const own: { broker: Broker | null } = { broker: null };
    /** One after the other: a welcome may bring a new name and new keys at once. */
    let writing: Promise<unknown> = Promise.resolve();
    const keep = (next: EnrolledAs) => {
      runner = next;
      writing = writing
        .then(() => (store.read() === null ? undefined : store.enrolled(identity, next)))
        .catch((error: unknown) => log.error({ error }, 'What the platform calls this machine was not kept'));
    };
    const place = createRunnerPlace({
      identity,
      runner: as,
      about: parts.about,
      data: folders.data,
      config: folders.config,
      vault: createVault({
        folder: join(folders.data, 'vault'),
        org_id: as.org_id,
        sealing_key: identity.sealing.private_key,
      }),
      recordings,
      updates,
      time,
      watch,
      log,
      quiet: () => own.broker?.whenIdle() ?? Promise.resolve(),
      onWelcome({ label }, jumped_ms) {
        trouble = null;
        if (runner !== null && label !== runner.label) keep({ ...runner, label });
        // What this program knows of used passes begins at a moment that has not come yet. So it begins again.
        if (jumped_ms < 0 && own.broker?.sessionCount === 0) {
          log.warn({ seconds: Math.round(jumped_ms / 1000) }, 'The clock of this machine is ahead');
          void own.broker.stop(0);
        }
      },
      onPassKeys(keys) {
        if (runner !== null) keep({ ...runner, pass_keys: [...keys] });
      },
      wipe,
    });
    const made = await createBroker({
      place,
      origin: parts.origin,
      socket: parts.socket,
      programs: parts.programs,
      reach: parts.reach,
      fetch: parts.fetch,
      clock,
      pace: machine,
      log,
      sessions_most: parts.sessions_most,
      work,
      volume: folders.data,
      ...(parts.random === undefined ? {} : { random: parts.random }),
    });
    own.broker = made;
    broker = made;
    const over = new AbortController();
    void (async () => {
      for (;;) {
        await machine.wait(looksForNewsMs, over.signal);
        const news = made.isConnected ? updates.news() : null;
        if (news !== null) await made.link.report('updated', news);
      }
    })().catch((error: unknown) => {
      if (!isOver) log.error({ error }, 'The result of an update was not reported');
    });
    try {
      if (stopped.signal.aborted) return 'stopped';
      const end = await made.run();
      return end.is === 'ended' ? end.why : 'stopped';
    } finally {
      isOver = true;
      over.abort();
      await made.destroy();
      broker = null;
    }
  }

  async function clean(): Promise<void> {
    for (;;) {
      try {
        const count = await recordings.removeOld();
        if (count > 0) log.info({ count }, 'Deleted recordings of more than 30 days');
      } catch (error) {
        log.error({ error }, 'Old recordings were not deleted');
      }
      await machine.wait(cleansEveryMs, stopped.signal);
    }
  }

  const isStopped = () => stopped.signal.aborted;
  return {
    /** Resolves when it was stopped. */
    async run(): Promise<void> {
      void watch.run(stopped.signal).catch(() => {});
      void clean().catch(() => {});
      let isTold = false;
      while (!isStopped()) {
        const why = await serve();
        if (isStopped()) return;
        let waits = 0;
        if (why === null) {
          runner = null;
          trouble = 'This machine is not enrolled. Make a code on Accounts and run: superseo-runner enroll';
          if (!isTold) log.warn({}, trouble);
          isTold = true;
          waits = looksForKeysMs;
        } else {
          isTold = false;
          if (why === 'revoked') {
            // It may have been told while it was connected, and is empty already.
            if (store.read() !== null) await wipe();
          } else if (why !== 'stopped') {
            trouble = whatEnded[why] ?? `The platform refused this machine: ${why.replaceAll('_', ' ')}.`;
            log.error({ why }, trouble);
            waits = triesAgainMs;
          }
        }
        await machine.wait(waits, stopped.signal).catch(() => {});
      }
    },
    /** Sessions get five minutes to end by themselves, or `waits`, and are then closed with their write-back. */
    async stop(waits?: number): Promise<void> {
      stopped.abort();
      await broker?.stop(waits);
    },
    /** For `status`, on the machine alone. */
    status: () => ({
      label: runner?.label ?? null,
      enrolled_at: runner?.enrolled_at ?? null,
      connected: broker?.isConnected ?? false,
      trouble,
    }),
    async vitals(): Promise<Vitals> {
      if (broker !== null) return broker.vitals();
      return {
        is_connected: false,
        sessions: 0,
        sessions_most: parts.sessions_most,
        session_memory: [],
        memory: await readMemory(),
        counts: newCounts(),
      };
    },
  };
}
export type Runner = ReturnType<typeof createRunner>;
