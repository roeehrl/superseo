/**
 * Hands on each written event: a word through Redis to open pages and held calls, and the event itself to
 * whoever queues work for it. Chapter 01 section 8. It runs in the worker as `superseo_system`, which may
 * call the two functions of its own and read no table (24 section 2).
 *
 * An event is marked only after everything it leads to was done. So a dispatcher that dies in between does
 * that part again, and a consumer has to bear an event twice. What it does it does in a transaction of the
 * event's organization, and a consumer that fails holds back its own organization alone.
 */
import type { Clock } from '@superseo/api-contract/primitives';
import type { Database, Trx } from '@superseo/db';
import type { Redis } from 'ioredis';
import { sql } from 'kysely';
import type { Log } from '../log.ts';
import { createBell } from './bell.ts';
import { busOf, channels } from './bus.ts';
import type { EventRow } from './visible.ts';

export interface EventConsumer {
  /** Its name in the log. */
  readonly name: string;
  /**
   * Gets the events of one organization in their order, at least once each. `trx` is a transaction of the
   * main app's role with the organization set. `orgId` is null for the platform's own events.
   */
  take(trx: Trx, orgId: string | null, events: readonly EventRow[]): Promise<void>;
}

export interface DispatcherParts {
  /** As `superseo_system`. */
  readonly system: Database;
  /** As `superseo_api`, for the consumers. */
  readonly database: Database;
  readonly redis: Redis;
  readonly clock: Clock;
  readonly log: Log;
  readonly consumers: readonly EventConsumer[];
}

export interface Dispatcher {
  /** The job `event.dispatch`: hands on everything that waits, and answers how many events. */
  drain(): Promise<number>;
  /** Milliseconds that the oldest waiting event has waited. 0 when none waits. The alert is at 60 seconds. */
  lagMs(): Promise<number>;
  /** Drains again and again, for events whose job was lost, until the signal. */
  run(signal: AbortSignal, everyMs?: number): Promise<void>;
}

/** One dispatcher works at a time. The number only has to be no other lock's. */
const lock = 7_201_001;
const batch = 500;
const most = 20_000;
const systemCaller = { kind: 'job', app: 'app' } as const;

export function createDispatcher(parts: DispatcherParts): Dispatcher {
  const { system, database, redis, clock, log, consumers } = parts;
  const bus = busOf(redis);

  const waitingEvents = async (trx: Trx, limit: number): Promise<EventRow[]> =>
    (await sql<EventRow>`select * from app.events_to_publish(${limit}::integer)`.execute(trx)).rows;

  /** One batch. `stuck` is how many of it stay, because a consumer failed. */
  function pass(limit: number): Promise<{ found: number; done: number }> {
    return system.transaction(systemCaller, async (trx) => {
      await sql`select pg_advisory_xact_lock(${lock}::bigint)`.execute(trx);
      const rows = await waitingEvents(trx, limit);
      const byOrg = new Map<string | null, EventRow[]>();
      for (const row of rows) byOrg.set(row.org_id, [...(byOrg.get(row.org_id) ?? []), row]);
      const done: string[] = [];
      for (const [orgId, unsorted] of byOrg) {
        // The function orders by the moment a change began, which is not the order in which it was numbered.
        const events = unsorted.toSorted((a, b) => a.number - b.number);
        try {
          await bus.publish(channels.events(orgId), String(events.at(-1)?.number));
          for (const consumer of consumers) await hand(consumer, orgId, events);
          done.push(...events.map((event) => event.id));
        } catch (error) {
          log.error({ error, org_id: orgId, from: events[0]?.number }, 'Events could not be handed on');
        }
      }
      if (done.length > 0) await sql`select app.mark_events_published(${done}::uuid[])`.execute(trx);
      return { found: rows.length, done: done.length };
    });
  }

  function hand(consumer: EventConsumer, orgId: string | null, events: readonly EventRow[]): Promise<void> {
    return database.transaction({ ...systemCaller, orgId: orgId ?? undefined }, (trx) =>
      consumer.take(trx, orgId, events),
    );
  }

  async function drain(): Promise<number> {
    let total = 0;
    let limit = batch;
    for (;;) {
      const { found, done } = await pass(limit);
      total += done;
      if (found < limit) return total;
      if (done === found) continue;
      // The front of the queue is held by an organization whose events stay. Look past it.
      if (limit >= most) return total;
      limit = Math.min(limit * 4, most);
    }
  }

  return {
    drain,
    async lagMs() {
      const [oldest] = await system.transaction(systemCaller, (trx) => waitingEvents(trx, 1), {
        readOnly: true,
      });
      return oldest === undefined ? 0 : Math.max(0, clock.now().getTime() - oldest.at.getTime());
    },
    async run(signal, everyMs = 1000) {
      const bell = createBell(clock);
      while (!signal.aborted) {
        try {
          await drain();
        } catch (error) {
          log.error({ error }, 'The event dispatcher failed. It tries again');
        }
        await bell.wait(everyMs, signal);
      }
    },
  };
}
