/**
 * Which brokers are connected, and asking one of them from any process: an API process that holds no socket
 * of it, or the worker. Chapter 04 section 7.1.
 *
 * Redis has one entry for each place, a runner or the cloud, and a channel for each socket. "Nothing lives only
 * there": each beat writes the entry again, and what a session is stands in the database. A question that was
 * under way when a socket dropped is asked again over the next one with the same id, and the broker does it once.
 */

import type { Clock, IdSource } from '@superseo/api-contract/primitives';
import {
  type AnswerOf,
  type ArgsTo,
  type BrokerAskName,
  type BrokerAsks,
  brokerAsks,
  type Fault,
  FaultError,
  NoAnswerError,
} from '@superseo/browser-protocol';
import type { Redis } from 'ioredis';
import { busOf } from '../../hub/bus.ts';

/** `cloud`, or `runner:<id>`. */
export type BrokerPlace = 'cloud' | `runner:${string}`;
export const placeOf = (runnerId: string | null): BrokerPlace =>
  runnerId === null ? 'cloud' : `runner:${runnerId}`;

export interface BrokerEntry {
  /** The socket. A newer one takes the place. Empty: the platform forgot which it was. */
  readonly link_id: string;
  /** Null: the cloud broker, which serves every organization. */
  readonly org_id: string | null;
  /** Its public X25519 key, in base64. */
  readonly sealing_key: string;
  readonly seen_at: number;
  /** Since when no socket is there. It may come back within the grace. */
  readonly dropped_at: number | null;
  /** How many sessions it takes at once, as it says itself. Null: it did not say. */
  readonly sessions_most: number | null;
  /** It ends what it has and takes nothing new. */
  readonly is_draining: boolean;
}
type Proved = Omit<BrokerEntry, 'seen_at' | 'dropped_at'>;

export type LinkMessage =
  | {
      readonly is: 'ask';
      readonly id: string;
      readonly name: string;
      readonly args: unknown;
      readonly waits_ms: number;
    }
  | { readonly is: 'close'; readonly why: 'replaced' | 'revoked' };
type Reply =
  | { readonly is: 'answer'; readonly data: unknown }
  | { readonly is: 'fault'; readonly fault: Fault }
  | { readonly is: 'lost' };

/** No socket of the broker is there, and none came back in time. */
export class NoBrokerError extends Error {
  constructor(place: BrokerPlace) {
    super(`No broker is connected for ${place}`);
    this.name = 'NoBrokerError';
  }
}

/** What an entry says that was written before a broker said it. */
const unsaid = { sessions_most: null, is_draining: false } as const;
const entries = 'browser:brokers';
const busyOrgs = 'browser:orgs';
const orgKey = (sessionId: string) => `browser:org_of:${sessionId}`;
/** Longer than any session, with the reports that wait for a socket. */
const orgKeptSeconds = 2 * 24 * 60 * 60;
export const browserChannels = {
  link: (linkId: string) => `browser:link:${linkId}`,
  answer: (askId: string) => `browser:answer:${askId}`,
  /** A new socket of this place is there. */
  up: (place: BrokerPlace) => `browser:up:${place}`,
  /** An organization whose sessions have to be looked at now, or `*` for all of them. */
  wake: 'browser:wake',
  /** Pictures for a live view, and what changed for it. */
  live: (sessionId: string) => `browser:live:${sessionId}`,
} as const;

/** Writes the entry only while the same socket still holds the place. */
const ifSame = `
local held = redis.call('HGET', KEYS[1], ARGV[1])
if not held or cjson.decode(held).link_id ~= ARGV[2] then return 0 end
if ARGV[3] == '' then redis.call('HDEL', KEYS[1], ARGV[1]) else redis.call('HSET', KEYS[1], ARGV[1], ARGV[3]) end
return 1`;

export interface BrokersParts {
  readonly redis: Redis;
  readonly clock: Clock;
  readonly ids: IdSource;
}

export function createBrokers({ redis, clock, ids }: BrokersParts) {
  const bus = busOf(redis);
  const now = () => clock.now().getTime();

  const find = async (place: BrokerPlace): Promise<BrokerEntry | null> => {
    const held = await redis.hget(entries, place);
    return held === null ? null : { ...unsaid, ...(JSON.parse(held) as BrokerEntry) };
  };
  const writeIfSame = async (place: BrokerPlace, linkId: string, entry: BrokerEntry | null) =>
    Number(
      await redis.eval(ifSame, 1, entries, place, linkId, entry === null ? '' : JSON.stringify(entry)),
    ) === 1;

  return {
    find,

    /** A socket was proved. The one before it, on whatever process, is told to go. */
    async up(place: BrokerPlace, entry: Proved): Promise<void> {
      const before = await find(place);
      const next: BrokerEntry = { ...entry, seen_at: now(), dropped_at: null };
      await redis.hset(entries, place, JSON.stringify(next));
      if (before !== null && before.link_id !== '' && before.link_id !== entry.link_id) {
        await bus.publish(
          browserChannels.link(before.link_id),
          JSON.stringify({ is: 'close', why: 'replaced' } satisfies LinkMessage),
        );
      }
      await bus.publish(browserChannels.up(place), entry.link_id);
    },

    /** It gave a sign of life. False: another socket has the place now. */
    async seen(place: BrokerPlace, entry: Proved): Promise<boolean> {
      const next: BrokerEntry = { ...entry, seen_at: now(), dropped_at: null };
      const held = await find(place);
      // Redis may have lost everything, or another process took a silent socket for gone.
      if (held === null || held.link_id === '') {
        await redis.hset(entries, place, JSON.stringify(next));
        await bus.publish(browserChannels.up(place), entry.link_id);
        return true;
      }
      return writeIfSame(place, entry.link_id, next);
    },

    /** Its socket is gone. From now on its grace runs. */
    async dropped(place: BrokerPlace, linkId: string): Promise<void> {
      const held = await find(place);
      if (held?.link_id !== linkId || held.dropped_at !== null) return;
      await writeIfSame(place, linkId, { ...held, dropped_at: now() });
    },

    /**
     * Since when nothing was heard of it. Null: it is there. A place with no entry gets one, so that a broker
     * that is connected has the time of a beat to say so after Redis lost its memory.
     */
    async goneSince(place: BrokerPlace, silenceMs: number): Promise<number | null> {
      const held = await find(place);
      if (held === null) {
        const unknown: BrokerEntry = {
          ...unsaid,
          link_id: '',
          org_id: null,
          sealing_key: '',
          seen_at: now(),
          dropped_at: now(),
        };
        await redis.hsetnx(entries, place, JSON.stringify(unknown));
        return now();
      }
      if (held.dropped_at !== null) return held.dropped_at;
      // The process that held the socket died with it.
      return now() - held.seen_at > silenceMs ? held.seen_at : null;
    },

    /** The entry of a place that is over is taken away. */
    async forget(place: BrokerPlace): Promise<void> {
      await redis.hdel(entries, place);
    },

    /** Closes its socket, wherever it is. */
    async close(place: BrokerPlace, why: 'revoked' | 'replaced'): Promise<void> {
      const held = await find(place);
      if (held === null || held.link_id === '') return;
      await bus.publish(
        browserChannels.link(held.link_id),
        JSON.stringify({ is: 'close', why } satisfies LinkMessage),
      );
    },

    /**
     * Asks the broker of a place and waits. Throws `NoBrokerError`, `NoAnswerError`, or the `FaultError` that
     * the broker answered.
     */
    async ask<Name extends BrokerAskName>(
      place: BrokerPlace,
      name: Name,
      args: ArgsTo<BrokerAsks, Name>,
      given: {
        readonly id?: string;
        readonly waits_ms?: number;
        readonly grace_ms?: number;
        readonly signal?: AbortSignal;
      } = {},
    ): Promise<AnswerOf<BrokerAsks, Name>> {
      const ask = brokerAsks[name] as BrokerAsks[Name] & { readonly waits_ms?: number };
      const id = given.id ?? ids.next();
      const waits_ms = given.waits_ms ?? ask.waits_ms ?? 30_000;
      // As long as the platform waits before it gives the sessions of a machine up (24 section 11).
      const grace = given.grace_ms ?? 30_000;
      const over = new AbortController();
      let reply: Reply | null = null;
      let changed = true;
      let turn = () => {};
      const note = () => {
        changed = true;
        turn();
      };
      const leave = [
        await bus.subscribe(browserChannels.answer(id), (message) => {
          // The answer may have been lost with the connection to Redis: who has it says it again.
          if (message === null) askedOver = null;
          else reply = JSON.parse(message) as Reply;
          note();
        }),
        await bus.subscribe(browserChannels.up(place), note),
      ];
      let isLate = false;
      // Whoever asked has gone.
      given.signal?.addEventListener('abort', note, { once: true });
      /** The socket that has the question. */
      let askedOver: string | null = null;
      const later = (ms: number) =>
        clock.wait(ms, over.signal).then(
          () => note(),
          () => {},
        );
      void clock.wait(waits_ms, over.signal).then(
        () => {
          isLate = true;
          note();
        },
        () => {},
      );
      try {
        let graceRuns = false;
        for (;;) {
          changed = false;
          const said = reply as Reply | null;
          reply = null;
          if (said?.is === 'answer') return brokerAsks[name].answer.parse(said.data) as never;
          if (said?.is === 'fault') {
            const { code, message, retry_at } = said.fault;
            throw new FaultError(code, message, retry_at === null ? null : new Date(retry_at));
          }
          if (isLate || given.signal?.aborted) throw new NoAnswerError(name);
          const held = await find(place);
          const goneAt = held?.dropped_at ?? null;
          if (held === null || (goneAt !== null && now() - goneAt >= grace)) throw new NoBrokerError(place);
          if (goneAt !== null || said?.is === 'lost') {
            if (!graceRuns) void later(grace);
            graceRuns = true;
          } else if (held.link_id !== askedOver) {
            askedOver = held.link_id;
            await bus.publish(
              browserChannels.link(held.link_id),
              JSON.stringify({ is: 'ask', id, name, args, waits_ms } satisfies LinkMessage),
            );
          }
          if (!changed) await new Promise<void>((resolve) => (turn = resolve));
        }
      } finally {
        over.abort();
        given.signal?.removeEventListener('abort', note);
        for (const stop of leave) stop();
      }
    },

    /** For the process that holds the socket. */
    answer: (askId: string, reply: Reply) =>
      bus.publish(browserChannels.answer(askId), JSON.stringify(reply)),

    /** The organizations that have a session queued or live, or a runner that is connected. */
    busy: () => redis.smembers(busyOrgs),
    async markBusy(orgId: string): Promise<void> {
      await redis.sadd(busyOrgs, orgId);
    },
    async markIdle(orgId: string): Promise<void> {
      await redis.srem(busyOrgs, orgId);
    },
    /** Whose a session is, for the cloud broker's reports: it serves everybody, and speaks of sessions alone. */
    async noteOrg(sessionId: string, orgId: string): Promise<void> {
      await redis.set(orgKey(sessionId), orgId, 'EX', orgKeptSeconds);
    },
    orgOfSession: (sessionId: string) => redis.get(orgKey(sessionId)),

    /** Has the sessions of an organization looked at now, or of all of them. */
    wake: (orgId: string | '*') => bus.publish(browserChannels.wake, orgId),

    bus,
  };
}
export type Brokers = ReturnType<typeof createBrokers>;
