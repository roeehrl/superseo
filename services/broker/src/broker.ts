/**
 * The broker of browser sessions: one line to the platform, and the sessions behind it. The same in the cloud and
 * on a person's machine. What differs is the `Place` that it is given (04 section 7.1, 24 section 11).
 */
import { randomUUID } from 'node:crypto';
import { mkdir, readdir, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { createPassGate, PassRefused } from '@superseo/api/secrets/broker';
import type { Clock } from '@superseo/api-contract/primitives';
import {
  type BrokerAsks,
  createMachineLink,
  FaultError,
  type Handlers,
  type LinkState,
  type OpenSocket,
  passClaimsSchema,
  type SessionToOpen,
  trustPassKeys,
} from '@superseo/browser-protocol';
import { outsideRunnerList } from '@superseo/guardrails/browser';
import type { BrowserPrograms } from './chrome/launch.ts';
import type { Reach } from './chrome/proxy.ts';
import { healthOf, newCounts, readMemory, type Vitals } from './health.ts';
import { createLedger } from './ledger.ts';
import type { Log } from './log.ts';
import type { Place } from './place/place.ts';
import { removeHalfWritten } from './profile/archive.ts';
import { createSession, type Session } from './session/session.ts';

export interface BrokerParts {
  readonly place: Place;
  /** RUNNER_ORIGIN: where it dials in, always outwards. */
  readonly origin: string;
  readonly socket: OpenSocket;
  readonly programs: BrowserPrograms & { readonly ffmpeg: string };
  readonly reach: Reach;
  readonly fetch: typeof fetch;
  /** The platform's time: passes, codes, limits and what is written down. */
  readonly clock: Clock;
  /** The machine's own time, by which a page settles and a hung one is given up. */
  readonly pace: Clock;
  readonly log: Log;
  readonly sessions_most: number;
  /** A directory in memory, for this program alone. It is emptied at the start. */
  readonly work: string;
  /** A directory on the volume, for the list of what runs and the encrypted profiles. */
  readonly volume: string;
  readonly newId?: () => string;
  readonly random?: () => number;
}

/** Sessions get so long to end by themselves when the program is told to stop (25 section 6). */
export const drainMs = 5 * 60_000;
const measureEveryMs = 15_000;
/** How long a place is kept for a session whose pass is on its way. The pass itself is good for as long. */
const roomKeptMs = 60_000;

export async function createBroker(parts: BrokerParts) {
  const { place, clock, pace, log, sessions_most, work, volume } = parts;
  const sessions = new Map<string, { readonly session: Session; readonly slot: number; hasLeft: boolean }>();
  /** Places kept for sessions that were announced, with until when. */
  const kept = new Map<string, number>();
  const reads = new Map<string, Date[]>();
  const counts = newCounts();
  let passKeys = place.pass_keys;
  /** Keys that the line named and nobody known vouched for. */
  let unknownKeys = 0;
  let isConnected = false;
  let isDraining = false;
  let idle: (() => void)[] = [];

  await mkdir(work, { recursive: true, mode: 0o700 });
  // What a program that was killed left there is of no use to anyone.
  for (const name of await readdir(work)) await rm(join(work, name), { recursive: true, force: true });
  await removeHalfWritten(volume);
  const ledger = await createLedger(join(volume, 'live.json'));
  const gate = createPassGate({ keys: () => passKeys, clock });

  /** Whether there is room for this one, beside those that run and those that were announced before it. */
  function hasRoomFor(id: string): boolean {
    const now = clock.now().getTime();
    for (const [other, until] of kept) if (until <= now) kept.delete(other);
    const running = [...sessions.values()].filter(({ hasLeft }) => !hasLeft).length;
    return running + kept.size - (kept.has(id) ? 1 : 0) < sessions_most;
  }

  const own = (id: string): Session => {
    const one = sessions.get(id);
    if (one === undefined) throw new FaultError('no_session', 'There is no such session here');
    return one.session;
  };
  function forget(id: string): void {
    const one = sessions.get(id);
    if (one === undefined) return;
    counts.connections_refused += one.session.refused;
    sessions.delete(id);
    void ledger
      .remove(id)
      .catch((error: unknown) => log.error({ error }, 'The list of sessions was not written'));
    if (sessions.size > 0) return;
    for (const resolve of idle.splice(0)) resolve();
    idle = [];
  }

  /** Everything that is said of the session has to be what the platform signed. */
  function checkPass({ pass, session_id, org_id, allow_list, profile }: SessionToOpen): void {
    const refused = (why: string) => new FaultError('pass_refused', why);
    let claims: unknown;
    try {
      claims = gate.accept(pass);
    } catch (error) {
      throw refused(error instanceof PassRefused ? error.message : 'The pass cannot be read');
    }
    const said = passClaimsSchema.safeParse(claims);
    if (!said.success) throw refused('The pass does not say what it has to');
    const { aud, ...of } = said.data;
    if (aud !== place.audience()) throw refused('The pass is for another place');
    const isSame =
      of.session_id === session_id &&
      of.org_id === org_id &&
      of.profile_id === (profile?.id ?? null) &&
      of.allow_list.length === allow_list.length &&
      of.allow_list.every((host, index) => host === allow_list[index]);
    if (!isSame) throw refused('The pass is for another session');
    const sites = place.sites();
    const outside = sites === null ? [] : outsideRunnerList(allow_list, sites);
    if (outside.length > 0) {
      throw refused(
        `This machine does not open ${outside.slice(0, 5).join(', ')}: its own list has no such site`,
      );
    }
  }

  async function open(asked: SessionToOpen): Promise<Record<string, never>> {
    const { session_id, org_id } = asked;
    try {
      if (isDraining) throw new FaultError('limit', 'This broker is about to stop');
      if (sessions.has(session_id)) throw new FaultError('state', 'This session runs here already');
      if (!hasRoomFor(session_id)) {
        throw new FaultError('limit', `This place takes ${sessions_most} sessions at once`);
      }
      checkPass(asked);
    } catch (error) {
      counts.sessions_not_taken += 1;
      throw error;
    }
    kept.delete(session_id);
    const taken = new Set([...sessions.values()].map(({ slot }) => slot));
    let slot = 0;
    while (taken.has(slot)) slot += 1;
    const session = createSession({
      open: asked,
      place,
      link: { ask: link.ask, report: reportOf },
      programs: parts.programs,
      reach: parts.reach,
      fetch: parts.fetch,
      clock,
      pace,
      log,
      dir: join(work, session_id),
      slot,
      reads,
      onCookies(changed) {
        ledger
          .changed(session_id, changed)
          .catch((error: unknown) => log.error({ error }, 'The list of sessions was not written'));
      },
      onRoom() {
        const one = sessions.get(session_id);
        if (one !== undefined) one.hasLeft = true;
      },
      onOver: () => forget(session_id),
    });
    sessions.set(session_id, { session, slot, hasLeft: false });
    counts.sessions_started += 1;
    await ledger.add({ session_id, org_id, cookies_changed: false });
    log.info({ session_id, org_id, kind: asked.kind }, 'A session begins');
    void session.start().catch(async (error: unknown) => {
      log.error({ error, session_id }, 'A session broke off');
      await session.destroy();
    });
    return {};
  }

  const handlers: Handlers<BrokerAsks> = {
    async beat() {
      return { health: await health(), sessions: ledger.all(), sessions_most, is_draining: isDraining };
    },
    session_room({ session_id }) {
      const has_room = !isDraining && hasRoomFor(session_id);
      if (has_room) kept.set(session_id, clock.now().getTime() + roomKeptMs);
      return { has_room, sessions_most, is_draining: isDraining };
    },
    session_open: open,
    read: ({ session_id, ...args }) => own(session_id).read({ session_id, ...args }),
    act: ({ session_id, ...args }) => own(session_id).act({ session_id, ...args }),
    frame: (args) => own(args.session_id).frame(args),
    async session_hands({ session_id, hands }) {
      await own(session_id).changeHands(hands);
      return {};
    },
    sign_in_look: ({ session_id }) => own(session_id).lookAtSignIn(),
    session_close({ session_id }) {
      // The answer does not wait for the write-back. `closed` says when it is over.
      void own(session_id).close();
      return {};
    },
    live_start(args) {
      own(args.session_id).liveStart(args);
      return {};
    },
    live_stop({ session_id, live_id }) {
      sessions.get(session_id)?.session.liveStop(live_id);
      return {};
    },
    async live_input(args) {
      await own(args.session_id).input(args);
      return {};
    },
    ...place.own,
    async revoked(args, id) {
      isDraining = true;
      await Promise.all([...sessions.values()].map(({ session }) => session.destroy()));
      return place.own.revoked(args, id);
    },
  };

  const link = createMachineLink({
    dialer: place.dialer,
    origin: parts.origin,
    open: parts.socket,
    identity: place.identity,
    sealing_key: place.sealing_key,
    about: () => ({
      ...place.about(),
      health: last === null ? {} : healthWith(last),
      sessions_most,
      is_draining: isDraining,
    }),
    sessions: () => ledger.all(),
    holds: () => place.holds(),
    enroll_code: place.enroll_code,
    handlers,
    clock,
    newId: parts.newId ?? randomUUID,
    ...(parts.random === undefined ? {} : { random: parts.random }),
    onState(state) {
      isConnected = state.is === 'up';
      if (state.is === 'up') {
        const { welcome } = state;
        const { trusted, unknown } = trustPassKeys(passKeys, welcome.pass_keys);
        const before = passKeys.map(({ public_key }) => public_key).join();
        passKeys = trusted;
        if (before !== trusted.map(({ public_key }) => public_key).join()) place.passKeysChanged?.(trusted);
        unknownKeys = unknown.length;
        if (unknownKeys > 0) {
          const keys = unknown.map(({ id }) => id);
          log.error(
            { keys },
            'The line names keys for passes that no known key vouches for. They count for nothing',
          );
        }
        place.welcomed(welcome);
        for (const id of welcome.close_sessions) void sessions.get(id)?.session.close();
        ledger.told().catch((error: unknown) => log.error({ error }, 'The list of sessions was not written'));
        log.info({ sessions: sessions.size }, 'Connected to the platform');
      } else if (state.is === 'down') log.warn({ code: state.code }, 'The line to the platform is down');
      else if (state.is === 'ended') log.warn({ why: state.why }, 'The line to the platform has ended');
    },
    onError: (error, where) => log.warn({ error, where }, 'The line to the platform'),
  });
  /** Counted as it is said, so that the numbers are those that the platform has. */
  const reportOf: typeof link.report = (name, args, given) => {
    if (name === 'session_failed') counts.sessions_failed += 1;
    if (name === 'closed') counts.sessions_finished += 1;
    return link.report(name, args, given);
  };

  let last: Vitals | null = null;
  async function vitals(): Promise<Vitals> {
    const [memory, ...session_memory] = await Promise.all([
      readMemory(),
      ...[...sessions.values()].map(({ session }) => session.memory()),
    ]);
    counts.session_memory_most = Math.max(counts.session_memory_most, ...session_memory);
    last = {
      is_connected: isConnected,
      sessions: sessions.size,
      sessions_most,
      session_memory,
      memory,
      counts,
    };
    return last;
  }
  const healthWith = (now: Vitals) => ({
    ...healthOf(now),
    ...(unknownKeys === 0 ? {} : { pass_keys_unknown: unknownKeys }),
    ...place.health?.(),
  });
  const health = async () => healthWith(await vitals());

  const over = new AbortController();
  /** Between two beats a session may hold much more than at either. */
  async function measure(): Promise<void> {
    for (;;) {
      await pace.wait(measureEveryMs, over.signal);
      if (sessions.size > 0) await vitals();
    }
  }

  /** Resolves when no session is left. */
  const whenIdle = (): Promise<void> =>
    sessions.size === 0 ? Promise.resolve() : new Promise((resolve) => idle.push(resolve));

  return {
    link,
    vitals,
    whenIdle,
    get sessionCount(): number {
      return sessions.size;
    },
    get isConnected(): boolean {
      return isConnected;
    },
    /** Dials in, and again after each drop. Resolves when it is stopped, refused or revoked. */
    async run(): Promise<LinkState> {
      await vitals();
      void measure().catch(() => {});
      try {
        return await link.run();
      } finally {
        over.abort();
      }
    },
    /**
     * Takes no session any more, gives those that run time to end by themselves, and then closes them with their
     * write-back (25 section 6). Stops the line when all of it is said.
     */
    async stop(waits = drainMs): Promise<void> {
      isDraining = true;
      const done = new AbortController();
      if (sessions.size > 0 && waits > 0) {
        log.info({ sessions: sessions.size }, 'Waiting for the sessions to end');
        await Promise.race([whenIdle(), clock.wait(waits, done.signal).catch(() => {})]);
        done.abort();
      }
      await Promise.all([...sessions.values()].map(({ session }) => session.close()));
      link.stop();
      over.abort();
    },
    /** Ends at once, with nothing written back: for a program that has lost its place. */
    async destroy(): Promise<void> {
      isDraining = true;
      await Promise.all([...sessions.values()].map(({ session }) => session.destroy()));
      link.stop();
      over.abort();
    },
  };
}
export type Broker = Awaited<ReturnType<typeof createBroker>>;
