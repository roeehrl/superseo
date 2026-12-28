/**
 * Keeps the brokers and the rows in step, for one organization at a time: what waits is placed, what closes is
 * told so, the input gate follows the hand-off, a switch closes, and a place that is gone loses its sessions.
 * Chapter 21 sections 14 and 14.1.
 *
 * It reads the rows and compares, whatever caused it: an event of the organization, a call of `wake`, a broker
 * that came or went, and the clock every few seconds. So a message that is lost costs seconds and no session.
 * Every API process does it, and the locks on the rows make each change happen once.
 */
import { FaultError, type Hands, NoAnswerError, timing } from '@superseo/browser-protocol';
import type { Redis } from 'ioredis';
import {
  type BrokerEntry,
  type BrokerPlace,
  browserChannels,
  NoBrokerError,
  placeOf,
} from '../domain/browser/brokers.ts';
import { giveUpCaptures, openCaptures, runIsOver, whyNeverComes } from '../domain/browser/captures.ts';
import { type Placing, placeFor, type ToOpen, tryStart, waitForRoom } from '../domain/browser/placing.ts';
import { goOffline } from '../domain/browser/runner-rows.ts';
import { noteRuns } from '../domain/browser/runs.ts';
import {
  beginClosing,
  endSession,
  type FailReason,
  type Failure,
  failSession,
} from '../domain/browser/session-ends.ts';
import { readRunnerPolicy } from '../domain/fleet/policy.ts';
import { channelOn, channels } from '../hub/bus.ts';
import { isStopped, readSwitches } from '../pipeline/switches.ts';
import { type BrowserParts, inOrg } from './parts.ts';

const everyMs = 5_000;
/** A browser that has not come up by then never will. While it waits for a code it says so, and that counts anew. */
const startsWithinMs = 3 * 60_000;
/** The write-back of a profile and the upload of a film. After that the lock is released all the same. */
const closesWithinMs = 10 * 60_000;
const tellAgainMs = 15_000;

type Queue = 'signed_in' | 'open_web';

export function createKeeper(parts: BrowserParts) {
  const { api, brokers, platformHosts } = parts;
  const { clock, log, ports } = api;
  const over = new AbortController();
  /** What each session was told last, so that it is not told every five seconds. */
  const told = new Map<string, { readonly what: Hands | 'close'; readonly at: number }>();
  const underWay = new Map<string, Promise<void>>();
  let listener: Redis | null = null;
  const turns = new Map<string, { again: boolean; done: Promise<void> }>();

  const failed = (error: unknown, what: string) => {
    if (!over.signal.aborted) log.error({ error }, what);
  };

  /** Work that waits for a broker does not hold up the rest. One at a time for each key. */
  function aside(key: string, work: () => Promise<void>): void {
    if (underWay.has(key) || over.signal.aborted) return;
    const done = work()
      .catch((error: unknown) => failed(error, `The browser work ${key.split(':')[0]} failed`))
      .finally(() => underWay.delete(key));
    underWay.set(key, done);
  }

  const fail = (orgId: string, sessionId: string, failure: Failure) =>
    inOrg(parts, orgId, (call) => failSession({ call, machines: ports.machines }, sessionId, failure));

  async function snapshot(orgId: string) {
    return inOrg(parts, orgId, async (call) => {
      const { trx } = call;
      const sessions = await trx
        .selectFrom('browser_sessions')
        .select([
          'id',
          'kind',
          'state',
          'runner_id',
          'starting_at',
          'last_progress_at',
          'closing_at',
          'account_id',
        ])
        .where('org_id', '=', orgId)
        .where('state', 'in', ['queued', 'starting', 'running', 'handoff', 'closing'])
        .orderBy('queued_at')
        .orderBy('id')
        .execute();
      if (sessions.length > 0) await noteRuns(call);
      const held = sessions.filter(({ state, kind }) => state === 'handoff' || kind === 'sign_in');
      const handoffs =
        held.length === 0
          ? []
          : await trx
              .selectFrom('handoffs')
              .select(['session_id', 'state', 'taken_by'])
              .where('org_id', '=', orgId)
              .where(
                'session_id',
                'in',
                held.map(({ id }) => id),
              )
              .execute();
      const runners = await trx
        .selectFrom('runners')
        .select(['id', 'state', 'online_since'])
        .where('org_id', '=', orgId)
        .where('state', '<>', 'enrolling')
        .execute();
      const { policy } = await readRunnerPolicy(trx);
      return { sessions, handoffs, runners, policy, switches: await readSwitches(trx, orgId) };
    });
  }
  type Snapshot = Awaited<ReturnType<typeof snapshot>>;
  type Session = Snapshot['sessions'][number];

  const wasTold = (id: string, what: Hands | 'close', lasts = Number.POSITIVE_INFINITY) => {
    const last = told.get(id);
    return last?.what === what && clock.now().getTime() - last.at < lasts;
  };
  const note = (id: string, what: Hands | 'close') => told.set(id, { what, at: clock.now().getTime() });

  function close(orgId: string, session: Session, place: BrokerPlace): void {
    if (wasTold(session.id, 'close', tellAgainMs)) return;
    aside(`close:${session.id}`, async () => {
      try {
        await brokers.ask(place, 'session_close', { session_id: session.id, why: session.state });
        note(session.id, 'close');
      } catch (error) {
        // The broker has nothing of it: there is nothing to write back, and the lock is free.
        if (error instanceof FaultError && error.fault.code === 'no_session') {
          await inOrg(parts, orgId, (call) => endSession({ call, machines: ports.machines }, session.id));
          await wakeFreed(orgId, place);
        } else if (error instanceof FaultError) failed(error, 'A broker did not close a session');
        // With no answer the clock comes back to it.
      }
    });
  }

  function setGate(session: Session, place: BrokerPlace, hands: Hands): void {
    if (wasTold(session.id, hands)) return;
    aside(`hands:${session.id}`, async () => {
      try {
        // Before the gate opens for a person, every live view looks who may see the pictures from now on.
        await brokers.bus.publish(browserChannels.live(session.id), JSON.stringify({ is: 'look' }));
        await brokers.ask(place, 'session_hands', { session_id: session.id, hands });
        note(session.id, hands);
        await brokers.bus.publish(browserChannels.live(session.id), JSON.stringify({ is: 'look' }));
      } catch (error) {
        if (error instanceof FaultError && error.fault.code !== 'no_session') {
          failed(error, 'A broker did not set the input gate');
        }
      }
    });
  }

  function start(orgId: string, { place, open }: ToOpen): void {
    const id = open.session_id;
    aside(`open:${id}`, async () => {
      try {
        await brokers.noteOrg(id, orgId);
        await brokers.ask(place, 'session_open', open);
        await inOrg(parts, orgId, ({ trx }) =>
          trx
            .updateTable('browser_sessions')
            .set({ pass_used_at: clock.now() })
            .where('org_id', '=', orgId)
            .where('id', '=', id)
            .execute(),
        );
      } catch (error) {
        const fault = error instanceof FaultError ? error.fault : null;
        const known: readonly string[] = ['pass_refused', 'profile_not_opened', 'browser_not_started'];
        const reason: FailReason =
          fault === null
            ? 'place_lost'
            : known.includes(fault.code)
              ? (fault.code as FailReason)
              : 'browser_not_started';
        const detail = fault?.message ?? 'The machine did not answer';
        await fail(orgId, id, { reason, detail, cookies_changed: false });
        if (reason === 'pass_refused') await refusedPass(orgId, place);
        await wakeFreed(orgId, place);
      }
    });
  }

  /** A runner that refuses a pass is on the security list (24 section 11). */
  async function refusedPass(orgId: string, place: BrokerPlace): Promise<void> {
    if (place === 'cloud') return;
    await inOrg(parts, orgId, ({ trx }) =>
      trx
        .insertInto('security_events')
        .values({
          org_id: orgId,
          at: clock.now(),
          kind: 'runner_pass_refused',
          record_kind: 'runner',
          record_id: place.slice('runner:'.length),
        })
        .execute(),
    );
  }

  /** The account is free for the next one, and a slot of the cloud is everybody's. */
  async function wakeFreed(orgId: string, place: BrokerPlace): Promise<void> {
    await brokers.wake(place === 'cloud' ? '*' : orgId);
  }

  async function lookAtLive(orgId: string, state: Snapshot): Promise<boolean> {
    const { runners, handoffs, policy, switches } = state;
    const now = clock.now().getTime();
    const grace = policy.offline_after_seconds * 1000;
    let changed = false;
    const goneFor = async (place: BrokerPlace) => {
      const since = await brokers.goneSince(place, Math.max(grace, timing.silence_ms));
      return since === null ? null : { since: new Date(since), isLost: now - since >= grace };
    };
    const lost = new Map<BrokerPlace, string>();
    for (const runner of runners) {
      const place = placeOf(runner.id);
      if (runner.state === 'revoked') {
        const held = await brokers.find(place);
        if (held !== null) {
          await brokers.close(place, 'revoked');
          await brokers.forget(place);
        }
        lost.set(place, 'The runner was revoked');
      } else if (runner.online_since !== null) {
        const gone = await goneFor(place);
        if (gone?.isLost !== true) continue;
        await inOrg(parts, orgId, ({ trx }) => goOffline(trx, orgId, runner.id, gone.since));
        lost.set(place, 'The runner went offline');
        changed = true;
      } else lost.set(place, 'The runner went offline');
    }
    const live = state.sessions.filter((session) => session.state !== 'queued');
    if (live.some(({ runner_id }) => runner_id === null) && (await goneFor('cloud'))?.isLost === true) {
      lost.set('cloud', 'The cloud browser went away');
    }

    for (const session of live) {
      const { id } = session;
      const place = placeOf(session.runner_id);
      const detail = lost.get(place);
      const act = async (work: Promise<unknown>) => {
        await work;
        changed = true;
      };
      const ending = <Result>(work: Parameters<typeof inOrg<Result>>[2]) => inOrg(parts, orgId, work);
      const { machines } = ports;
      if (detail !== undefined) {
        await act(fail(orgId, id, { reason: 'place_lost', detail, cookies_changed: false }));
        await wakeFreed(orgId, place);
        continue;
      }
      if (session.state !== 'closing' && isStopped(switches, 'browser')) {
        await act(ending((call) => beginClosing({ call, machines }, id, 'switch')));
        if (session.state === 'starting') close(orgId, session, place);
        continue;
      }
      switch (session.state) {
        case 'starting': {
          const began = session.starting_at?.getTime() ?? now;
          if (now - Math.max(began, session.last_progress_at?.getTime() ?? 0) < startsWithinMs) break;
          close(orgId, session, place);
          await act(
            fail(orgId, id, {
              reason: 'browser_not_started',
              detail: 'The browser did not come up in time',
              cookies_changed: false,
            }),
          );
          break;
        }
        case 'closing':
          if (now - (session.closing_at?.getTime() ?? now) >= closesWithinMs) {
            await act(ending((call) => endSession({ call, machines }, id)));
            await wakeFreed(orgId, place);
          } else close(orgId, session, place);
          break;
        case 'handoff': {
          const isTaken = handoffs.some((row) => row.session_id === id && row.state === 'taken');
          setGate(session, place, isTaken ? 'person' : 'nobody');
          break;
        }
        case 'running':
          // The person signed in and handed it back: that was all this session was for (21 section 14.1).
          if (
            session.kind === 'sign_in' &&
            handoffs.some((row) => row.session_id === id && row.state === 'returned')
          ) {
            await act(ending((call) => beginClosing({ call, machines }, id, 'goal_met')));
          } else setGate(session, place, 'agent');
          break;
      }
    }
    return changed;
  }

  async function connectedFor(orgId: string, runners: Snapshot['runners']) {
    const places: BrokerPlace[] = [
      'cloud',
      ...runners.filter(({ state }) => state === 'enrolled').map(({ id }) => placeOf(id)),
    ];
    const found = new Map<BrokerPlace, BrokerEntry>();
    for (const place of places) {
      const entry = await brokers.find(place);
      if (entry === null || entry.link_id === '' || entry.dropped_at !== null) continue;
      if (clock.now().getTime() - entry.seen_at > timing.silence_ms) continue;
      // What the entry says of its owner is compared too: a runner never works for anybody else.
      if (entry.org_id === null ? place === 'cloud' : entry.org_id === orgId) found.set(place, entry);
    }
    return found;
  }

  /**
   * The broker keeps the room for this session for a minute. It is asked while no transaction is open, and before
   * the session is started: one that has started cannot go back to its queue (21 section 14).
   */
  async function hasRoom(place: BrokerPlace, session_id: string): Promise<boolean> {
    try {
      return (await brokers.ask(place, 'session_room', { session_id }, { grace_ms: 0 })).has_room;
    } catch (error) {
      if (error instanceof NoBrokerError || error instanceof NoAnswerError) return false;
      // A machine with an older program does not know the question. It answers the opening itself.
      if (error instanceof FaultError) return error.fault.code !== 'limit';
      throw error;
    }
  }

  async function placeQueued(orgId: string, state: Snapshot, queue: Queue): Promise<void> {
    const waiting = state.sessions.filter(
      (session) => session.state === 'queued' && (session.account_id === null) === (queue === 'open_web'),
    );
    if (waiting.length === 0) return;
    const connected = await connectedFor(orgId, state.runners);
    const placing = <Result>(work: (given: Placing) => Promise<Result>) =>
      inOrg(parts, orgId, async (call) =>
        work({
          call,
          machines: ports.machines,
          secrets: ports.secrets,
          switches: await readSwitches(call.trx, orgId),
          platform_hosts: platformHosts,
          connected,
        }),
      );
    for (const { id } of waiting) {
      const place = await placing((given) => placeFor(given, id));
      if (place === null) continue;
      if (!(await hasRoom(place, id))) {
        await placing((given) => waitForRoom(given, id, place));
        continue;
      }
      const opened = await placing((given) => tryStart(given, id, place));
      if (opened !== null) start(orgId, opened);
    }
  }

  /**
   * The files of a capture whose session or run is over. A run that met its goal and left its session open has made
   * the last take too: the session is closed as one that met it, and the broker brings what it has. A run also ends
   * well when it only says that the goal was not met, and then the take that is open is half a scene.
   */
  async function lookAtCaptures(orgId: string): Promise<boolean> {
    const open = await inOrg(parts, orgId, openCaptures);
    if (open.length === 0) return false;
    const never = open.flatMap((one) => {
      const why = whyNeverComes(one);
      return why === null ? [] : [{ file_id: one.file_id, why }];
    });
    if (never.length > 0) await inOrg(parts, orgId, (call) => giveUpCaptures(call, never));
    const left = new Map(
      open
        .filter(
          ({ run_state, session_state }) => runIsOver.includes(run_state) && session_state === 'running',
        )
        .map(({ session_id, run_state, outcome }) => [
          session_id,
          run_state === 'done' && outcome === 'goal_met' ? ('goal_met' as const) : ('no_progress' as const),
        ]),
    );
    for (const [id, why] of left) {
      if (id === null) continue;
      await inOrg(parts, orgId, (call) =>
        beginClosing({ call, machines: ports.machines }, id, why, 'The run that worked it has ended'),
      );
    }
    return never.length < open.length;
  }

  async function lookOnce(orgId: string, queues: readonly Queue[]): Promise<void> {
    const hasCaptures = await lookAtCaptures(orgId);
    let state = await snapshot(orgId);
    if (await lookAtLive(orgId, state)) {
      state = await snapshot(orgId);
      await lookAtLive(orgId, state);
    }
    for (const queue of queues) await placeQueued(orgId, state, queue);
    const isBusy =
      hasCaptures ||
      state.sessions.length > 0 ||
      state.runners.some(({ online_since }) => online_since !== null);
    await (isBusy ? brokers.markBusy(orgId) : brokers.markIdle(orgId));
  }

  /** One look after the other for each organization. What comes in between is one more look at the end. */
  function look(orgId: string, queues: readonly Queue[] = ['signed_in', 'open_web']): Promise<void> {
    if (over.signal.aborted) return Promise.resolve();
    const running = turns.get(orgId);
    if (running !== undefined) {
      running.again = true;
      return running.done;
    }
    const turn = { again: false, done: Promise.resolve() };
    turns.set(orgId, turn);
    turn.done = (async () => {
      let next = queues;
      do {
        turn.again = false;
        await lookOnce(orgId, next).catch((error: unknown) =>
          failed(error, 'The browser sessions of an organization were not looked at'),
        );
        next = ['signed_in', 'open_web'];
      } while (turn.again && !over.signal.aborted);
      turns.delete(orgId);
    })();
    return turn.done;
  }

  /** A signed-in session goes before a read of the open web, whoever's they are (04 section 7.1). */
  async function lookAtAll(): Promise<void> {
    const orgs = await brokers.busy();
    for (const orgId of orgs) await look(orgId, ['signed_in']);
    for (const orgId of orgs) await look(orgId);
  }

  return {
    look,
    wakeFreed,
    /** What the gate was told is no longer known: the browser is a new one. */
    forget: (sessionId: string) => told.delete(sessionId),

    async start(): Promise<void> {
      await brokers.bus.subscribe(browserChannels.wake, (orgId) => {
        const work = orgId === null || orgId === '*' ? lookAtAll() : look(orgId);
        work.catch((error: unknown) => failed(error, 'The browser sessions were not looked at'));
      });
      // The number of each newest event, of every organization: whatever changed a session wrote one. A switch of
      // the platform is an event of the platform itself.
      const events = channelOn(api.redis, channels.events(null)).slice(0, -'platform'.length);
      listener = api.redis.duplicate({ maxRetriesPerRequest: null, lazyConnect: true });
      listener.on('error', () => {});
      listener.on('pmessage', (_pattern: string, channel: string) => {
        const whose = channel.slice(events.length);
        const work = whose === 'platform' ? lookAtAll() : look(whose);
        work.catch((error: unknown) => failed(error, 'The browser sessions were not looked at'));
      });
      await listener.psubscribe(`${events.replace(/[*?[\]\\]/g, '\\$&')}*`);
      void (async () => {
        for (;;) {
          await clock.wait(everyMs, over.signal);
          await lookAtAll().catch((error: unknown) =>
            failed(error, 'The browser sessions were not looked at'),
          );
        }
      })().catch(() => {});
    },

    async stop(): Promise<void> {
      over.abort();
      listener?.disconnect();
      await Promise.allSettled([...turns.values()].map(({ done }) => done));
    },
  };
}
export type Keeper = ReturnType<typeof createKeeper>;
