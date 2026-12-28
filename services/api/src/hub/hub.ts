/**
 * The one hub. Chapter 01 section 8. Everything that is told of a change reads the same rows here: the
 * page's stream, superseo_watch and superseo_wait.
 *
 * A reader listens first and reads second, and goes on from the number of the last event it read. It reads
 * when it is woken, and every 25 seconds in any case, so a dispatcher or a Redis that stands still makes a
 * page slower and loses nothing.
 */
import { refuse } from '@superseo/api-contract/ops';
import type { ApiCaller } from '@superseo/api-contract/ports';
import type { Clock, IdSource } from '@superseo/api-contract/primitives';
import type { Database, Trx } from '@superseo/db';
import type { Redis } from 'ioredis';
import type { HardSwitches } from '../pipeline/switches.ts';
import { databaseCaller } from '../pipeline/who.ts';
import { type Bell, createBell } from './bell.ts';
import { busOf, channels } from './bus.ts';
import { hold } from './held.ts';
import { type EventPage, type EventQuery, newestNumber, readEvents } from './read.ts';
import { callerToday, switchesLetRead } from './still.ts';
import { type HubEvent, readerOf } from './visible.ts';

export interface HubParts {
  /** As this server's role. */
  readonly database: Database;
  readonly redis: Redis;
  readonly clock: Clock;
  readonly ids: IdSource;
  readonly hard: HardSwitches;
}

/** The longest that a call is held. Chapter 01 section 8. */
export const heldForMs = 50_000;
/** How often a stream says that it is there, and looks for itself. */
export const beatMs = 25_000;
/** How often a held call looks at the steps of a run, beside what wakes it. */
const lookMs = 5_000;
/** How many progress lines an answer carries. */
const linesKept = 10;

export interface Progress {
  readonly kind: string;
  readonly id: string;
}

export interface FollowRequest<Value> {
  /**
   * What is waited for: a run, a job, an approval, a hand-off, a standing approval. `job` is not a record
   * with events: `read` alone tells how it stands, and it is asked again every 5 seconds.
   */
  readonly records: readonly { readonly kind: string; readonly id: string }[];
  /** Reads the state as the caller: `run.get`, `approval.get`, `standing.get` through the pipeline. */
  read(): Promise<{ readonly done: boolean; readonly value: Value }>;
  /** The number in the answer of the call that started the work. Lines before it are not told. */
  readonly after?: number | undefined;
  /** 50 seconds at most. */
  readonly forMs?: number | undefined;
  /** Each new line as it comes, for a progress notification on the held call. */
  onLine?(line: string): void;
  readonly signal?: AbortSignal | undefined;
}

export interface Followed<Value> {
  readonly done: boolean;
  readonly value: Value;
  /** The last lines of what happened, the oldest first. */
  readonly lines: readonly string[];
  /** `after` of the next call, while it is not done. */
  readonly cursor: number;
}

export interface WatchRequest extends Omit<EventQuery, 'after'> {
  /** Left out: from now on. */
  readonly after?: number | undefined;
  readonly forMs?: number | undefined;
  readonly signal?: AbortSignal | undefined;
}

export type StreamItem =
  | { readonly kind: 'start'; readonly cursor: number }
  | { readonly kind: 'event'; readonly event: HubEvent }
  /** The cursor passed over events that are not this reader's. */
  | { readonly kind: 'cursor'; readonly cursor: number }
  | { readonly kind: 'missed'; readonly cursor: number }
  | { readonly kind: 'progress'; readonly record: Progress }
  | { readonly kind: 'page'; readonly message: unknown }
  | { readonly kind: 'beat' };

export interface StreamRequest {
  readonly after?: number | undefined;
  readonly signal: AbortSignal;
  /** The tab, once `gui.view_register` gave it an id. What its page is asked comes over the same stream. */
  readonly viewId?: string | undefined;
}

export interface Hub {
  /** A read as this caller, held to the session, the role and the switches as they are now. */
  reading<Result>(caller: ApiCaller, work: (trx: Trx, today: ApiCaller) => Promise<Result>): Promise<Result>;
  newest(caller: ApiCaller): Promise<number>;
  read(caller: ApiCaller, query: EventQuery): Promise<EventPage>;
  /** superseo_watch: the next events from a cursor. It answers at once when there are some. */
  watch(caller: ApiCaller, request: WatchRequest): Promise<EventPage>;
  /** superseo_wait: holds until `read` says it is done, or the time is up. */
  follow<Value>(caller: ApiCaller, request: FollowRequest<Value>): Promise<Followed<Value>>;
  /** The page's stream. It throws the refusal that ends it, such as a session that is over. */
  stream(caller: ApiCaller, request: StreamRequest): AsyncGenerator<StreamItem, void, undefined>;
}

/** Tells whoever watches a record that its work went on, after the transaction that stored the step. */
export function announceProgress(redis: Redis, orgId: string | null, record: Progress): Promise<void> {
  return busOf(redis).publish(channels.progress(orgId), JSON.stringify({ kind: record.kind, id: record.id }));
}

export function createHub(parts: HubParts): Hub {
  const { database, redis, clock, hard } = parts;
  const bus = busOf(redis);

  async function reading<Result>(
    caller: ApiCaller,
    work: (trx: Trx, today: ApiCaller) => Promise<Result>,
  ): Promise<Result> {
    if (caller.server === 'main' && caller.orgId === null) {
      throw refuse.role('viewer', 'You are not a member of an organization here.');
    }
    const staff =
      caller.server === 'admin' && caller.orgId !== null
        ? await database.transaction(
            databaseCaller(caller, null),
            (trx) => callerToday(trx, caller, clock.now()),
            { readOnly: true },
          )
        : null;
    return database.transaction(
      databaseCaller(caller, caller.orgId),
      async (trx) => {
        const today = staff ?? (await callerToday(trx, caller, clock.now()));
        await switchesLetRead(trx, today, hard);
        return work(trx, today);
      },
      { readOnly: true },
    );
  }
  const read = (caller: ApiCaller, query: EventQuery): Promise<EventPage> =>
    reading(caller, (trx, today) => readEvents(trx, readerOf(today), clock.now(), query));
  const newest = (caller: ApiCaller): Promise<number> =>
    reading(caller, (trx) => newestNumber(trx, caller.orgId));

  /** Listens to channels while `work` runs. */
  async function listening<Result>(
    names: readonly string[],
    listener: (channel: string, message: string | null) => void,
    work: () => Promise<Result>,
  ): Promise<Result> {
    const leave: (() => void)[] = [];
    try {
      for (const name of names) leave.push(await bus.subscribe(name, (message) => listener(name, message)));
      return await work();
    } finally {
      for (const stop of leave) stop();
    }
  }

  const heldTime = (asked: number | undefined): number =>
    Math.min(Math.max(asked ?? heldForMs, 0), heldForMs);
  const until = (given: AbortSignal | undefined): AbortSignal => given ?? new AbortController().signal;

  /** What went on in the followed runs since the last look: one line for each step. */
  async function stepLines(caller: ApiCaller, runIds: readonly string[], told: Map<string, string>) {
    if (runIds.length === 0) return [];
    const { orgId } = caller;
    if (orgId === null) return [];
    const steps = await reading(caller, (trx, today) =>
      trx
        .selectFrom('run_steps')
        .innerJoin('runs', (join) =>
          join.onRef('runs.org_id', '=', 'run_steps.org_id').onRef('runs.id', '=', 'run_steps.run_id'),
        )
        .select([
          'run_steps.id',
          'run_steps.run_id',
          'run_steps.seq',
          'run_steps.attempt',
          'run_steps.kind',
          'run_steps.name',
          'run_steps.state',
          'run_steps.updated_at',
        ])
        .where('run_steps.org_id', '=', orgId)
        .where('run_steps.run_id', 'in', [...runIds])
        .$if(today.kind === 'platform_agent' && today.productId !== null, (query) =>
          query.where((eb) =>
            eb.or([
              eb('runs.product_id', 'is', null),
              eb('runs.product_id', '=', today.kind === 'platform_agent' ? today.productId : null),
            ]),
          ),
        )
        .orderBy('run_steps.updated_at', 'desc')
        .orderBy('run_steps.seq', 'desc')
        .limit(linesKept)
        .execute(),
    );
    const fresh = steps.filter((step) => told.get(step.id) !== step.state).reverse();
    for (const step of fresh) told.set(step.id, step.state);
    return fresh.map((step) => {
      const words = { model_call: 'model call', tool_call: 'tool call', handoff: 'hand-off', wait: 'wait' };
      const kind = words[step.kind as keyof typeof words];
      const again = step.attempt > 1 ? `, try ${step.attempt}` : '';
      const name = step.name === '' ? '' : ` ${step.name}`;
      return `${step.updated_at.toISOString()} step ${step.seq}: ${kind}${name}${again}, ${step.state}`;
    });
  }

  async function follow<Value>(caller: ApiCaller, request: FollowRequest<Value>): Promise<Followed<Value>> {
    const { records, onLine } = request;
    const signal = until(request.signal);
    const lines: string[] = [];
    const told = new Map<string, string>();
    const runIds = records.filter(({ kind }) => kind === 'run').map(({ id }) => id);
    const bell = createBell(clock);
    const ends = clock.now().getTime() + heldTime(request.forMs);
    const watched = [channels.events(caller.orgId), channels.progress(caller.orgId)];

    return listening(watched, ring, async () => {
      let cursor = request.after ?? (await newest(caller));
      for (;;) {
        cursor = await gather(cursor);
        const { done, value } = await request.read();
        const left = ends - clock.now().getTime();
        if (done || left <= 0 || signal.aborted) {
          // What came between the look and the answer belongs to the answer.
          if (done) cursor = await gather(cursor);
          return { done, value, lines: lines.slice(-linesKept), cursor };
        }
        await bell.wait(Math.min(left, lookMs), signal);
      }
    });

    function ring(channel: string, message: string | null): void {
      // A step of a run that nobody here follows is no reason to look.
      if (channel === channels.progress(caller.orgId) && message !== null) {
        const { kind, id } = JSON.parse(message) as Progress;
        if (!records.some((record) => record.kind === kind && record.id === id)) return;
      }
      bell.ring();
    }

    async function gather(from: number): Promise<number> {
      let at = from;
      const say = (line: string) => {
        lines.push(line);
        onLine?.(line);
      };
      for (const line of await stepLines(caller, runIds, told)) say(line);
      for (;;) {
        const page = await read(caller, { after: at, records });
        for (const event of page.events) say(lineOf(event));
        at = page.cursor;
        // Behind the kept window: `read` tells the state, and the lines go on from now.
        if (!page.more) return at;
      }
    }
  }

  async function watch(caller: ApiCaller, request: WatchRequest): Promise<EventPage> {
    const { forMs, signal: given, ...query } = request;
    const signal = until(given);
    const bell = createBell(clock);
    const ends = clock.now().getTime() + heldTime(forMs);
    return listening(
      [channels.events(caller.orgId)],
      () => bell.ring(),
      async () => {
        let after = query.after ?? (await newest(caller));
        for (;;) {
          const page = await read(caller, { ...query, after });
          if (page.missed || page.events.length > 0) return page;
          after = page.cursor;
          const left = ends - clock.now().getTime();
          if (left <= 0 || signal.aborted) return page;
          if (!page.more) await bell.wait(Math.min(left, beatMs), signal);
        }
      },
    );
  }

  async function* stream(
    caller: ApiCaller,
    request: StreamRequest,
  ): AsyncGenerator<StreamItem, void, undefined> {
    const { signal, viewId } = request;
    const { orgId } = caller;
    const bell: Bell = createBell(clock);
    const beside: StreamItem[] = [];
    const leave: (() => void)[] = [];
    try {
      const add = async (channel: string, listener: (message: string) => void) => {
        leave.push(
          await bus.subscribe(channel, (message) => {
            if (message !== null) listener(message);
            bell.ring();
          }),
        );
      };
      await add(channels.events(orgId), () => {});
      await add(channels.progress(orgId), (message) => {
        // Steps come fast, and a page reads the run again: one word for one record is enough.
        const record = JSON.parse(message) as Progress;
        const waits = beside.some(
          (item) =>
            item.kind === 'progress' && item.record.kind === record.kind && item.record.id === record.id,
        );
        if (!waits) beside.push({ kind: 'progress', record });
      });
      if (viewId !== undefined && 'identityId' in caller) {
        await add(channels.page(caller.server, orgId, caller.identityId), (text) => {
          const message = JSON.parse(text) as { view_id?: string };
          if (message.view_id === viewId) beside.push({ kind: 'page', message });
        });
      }
      let cursor = request.after ?? (await newest(caller));
      yield { kind: 'start', cursor };
      let last: 'rung' | 'time' | 'ended' = 'rung';
      while (last !== 'ended') {
        // What the page is asked expires in seconds, so it goes before the events.
        for (const item of beside.splice(0)) yield item;
        const page = await read(caller, { after: cursor });
        if (page.missed) yield { kind: 'missed', cursor: page.cursor };
        for (const event of page.events) yield { kind: 'event', event };
        if (!page.missed && page.cursor > (page.events.at(-1)?.number ?? cursor)) {
          yield { kind: 'cursor', cursor: page.cursor };
        }
        cursor = page.cursor;
        if (page.more || beside.length > 0) {
          if (signal.aborted) return;
          continue;
        }
        last = await bell.wait(beatMs, signal);
        if (last === 'time') yield { kind: 'beat' };
      }
    } finally {
      for (const stop of leave) stop();
    }
  }

  return {
    reading,
    newest,
    read,
    watch: (caller, request) =>
      hold(parts, 'watch', caller, heldTime(request.forMs), () => watch(caller, request)),
    follow: (caller, request) =>
      hold(parts, 'wait', caller, heldTime(request.forMs), () => follow(caller, request)),
    stream,
  };
}

/** `2027-01-12T09:00:00.000Z approval.approved: pending to approved`. */
export function lineOf(event: HubEvent): string {
  const { state_before: from, state_after: to } = event;
  const change = to === null || from === to ? '' : from === null ? `: ${to}` : `: ${from} to ${to}`;
  return `${event.at} ${event.name}${change}`;
}
