/**
 * The channels in Redis. A message only says that there is something to read: the events are in the database,
 * the tabs in a key. So a message that is lost costs time and no event, and after a broken connection every
 * listener is woken to look for itself. "Nothing lives only there" (24 section 2).
 */
import type { Server } from '@superseo/api-contract/ops';
import type { Redis } from 'ioredis';

/** The names carry the organization (24 section 2). */
const place = (orgId: string | null): string => orgId ?? 'platform';
export const channels = {
  /** The number of the newest event that was handed on. */
  events: (orgId: string | null) => `hub:events:${place(orgId)}`,
  /** `{ kind, id }` of a record whose work went on without an event: a step of a run. */
  progress: (orgId: string | null) => `hub:progress:${place(orgId)}`,
  /** What one person's open tabs are asked and told. */
  page: (server: Server, orgId: string | null, identityId: string) =>
    `hub:page:${server}:${place(orgId)}:${identityId}`,
  intent: (id: string) => `hub:intent:${id}`,
  /** The answer of one chat run grew. Its parts are in the list of the same name (`chat/text.ts`). */
  chat: (orgId: string, runId: string) => `hub:chat:${place(orgId)}:${runId}`,
  /** The provider message id of a delivery report received by POST /hooks/resend. */
  mailReported: () => 'comms:mail_reported',
} as const;

/**
 * A channel as this connection's program names it. A connection with a prefix puts it before its keys and never
 * before a channel, and channels are shared by all databases of a Redis: without this, two programs that share
 * one would wake each other's listeners.
 */
export const channelOn = (redis: Redis, channel: string): string =>
  `${redis.options.keyPrefix ?? ''}${channel}`;

/** Gets each message, and null when some may have been lost. */
export type Listener = (message: string | null) => void;

export interface Bus {
  publish(channel: string, message: string): Promise<void>;
  /** Resolves when the channel is listened to: what is read after that misses nothing. */
  subscribe(channel: string, listener: Listener): Promise<() => void>;
}

const buses = new WeakMap<Redis, Bus>();

/** The one bus of a program. It has one more connection, made when it is first listened to. */
export function busOf(redis: Redis): Bus {
  let bus = buses.get(redis);
  if (bus === undefined) {
    bus = createBus(redis);
    buses.set(redis, bus);
  }
  return bus;
}

function createBus(redis: Redis): Bus {
  const listeners = new Map<string, Set<Listener>>();
  let subscriber: Redis | null = null;

  function listening(): Redis {
    if (subscriber !== null) return subscriber;
    // A listener waits as long as it takes: a wait that gave up would never hear anything again.
    const made = redis.duplicate({ maxRetriesPerRequest: null, lazyConnect: true });
    let before = false;
    made.on('message', (channel: string, message: string) => {
      for (const listener of [...(listeners.get(channel) ?? [])]) listener(message);
    });
    made.on('ready', () => {
      if (before) for (const set of listeners.values()) for (const listener of [...set]) listener(null);
      before = true;
    });
    // The program's own connection reports the fault. This one connects again by itself.
    made.on('error', () => {});
    redis.once('end', () => made.disconnect());
    subscriber = made;
    return made;
  }

  return {
    async publish(channel, message) {
      await redis.publish(channelOn(redis, channel), message);
    },
    async subscribe(name, listener) {
      const channel = channelOn(redis, name);
      const connection = listening();
      const held = listeners.get(channel) ?? new Set<Listener>();
      listeners.set(channel, held);
      held.add(listener);
      let on = true;
      const leave = () => {
        if (!on) return;
        on = false;
        held.delete(listener);
        if (held.size > 0 || listeners.get(channel) !== held) return;
        listeners.delete(channel);
        connection.unsubscribe(channel).catch(() => {});
      };
      try {
        // Asked for by every listener, not only the first: each has to know that it is in force.
        await connection.subscribe(channel);
      } catch (error) {
        leave();
        throw error;
      }
      return leave;
    },
  };
}
