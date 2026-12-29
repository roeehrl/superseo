/**
 * The one stream of a tab: `GET /v1/stream`. Chapter 05 section 2, chapter 01 section 9. It says what changed, and a
 * reading then asks again: the stream itself carries no content. Nothing polls, and the waits here are for the
 * connection alone.
 */
import type { Clock, Refusal } from '@superseo/api-contract/primitives';
import { createStore, type Store } from '../define/store.ts';
import type { TabStore } from '../platform/types.ts';
import { isAboutOrganization } from '../session/session.ts';
import { createStreamParser, type StreamMessage } from './sse.ts';

/** What the hub sends of an event: ids and states, and never what a record says. */
export interface LiveEvent {
  readonly number: number;
  readonly at: string;
  readonly name: string;
  readonly record: { readonly kind: string; readonly id: string } | null;
  readonly product_id: string | null;
  readonly state_before: string | null;
  readonly state_after: string | null;
  readonly by: unknown;
  readonly operation: string | null;
  readonly params: unknown;
  readonly placeholder: unknown;
}

export interface LiveHandlers {
  /** The server listens from now on. `isResumed`: from the number that was given, so that nothing is missing. */
  started(isResumed: boolean): void;
  /** A try did not get through, or a connection was lost. The next one follows. */
  away(): void;
  event(event: LiveEvent): void;
  /** Work went on for this record, which is not worth an event. */
  progress(record: { readonly kind: string; readonly id: string }): void;
  /** The hub no longer holds what came since the cursor: everything is to be read again. */
  missed(): void;
  /** An intent of a linked agent, and a change of this tab's view. `src/agent` reads them. */
  intent(intent: unknown): void;
  view(view: unknown): void;
  /** The session is over or elsewhere, or the person may no longer be here. The reader is off by then. */
  ended(refusal: Refusal | null): void;
  /** The server no longer knows the view that the stream was opened with: it is to be registered again. */
  viewGone(): void;
}

export type LiveState =
  | { readonly state: 'off' }
  | { readonly state: 'live' }
  /** `is_late`: for more than 10 seconds, so the page says that it is not live. */
  | { readonly state: 'connecting'; readonly since: string; readonly is_late: boolean };

export interface LiveReader extends Store<LiveState> {
  /** `wait`: how long before the first try, in milliseconds. */
  start(wait?: number): void;
  stop(): void;
  /** Tries at once: the connection or the person is back. A stream that has long said nothing is opened again. */
  wake(force?: boolean): void;
  /** The view of this tab, which intents are sent to. The stream is opened again with it. */
  setView(id: string | null): void;
  /** When the server last said anything. */
  readonly heardAt: Date | null;
}

export interface LiveReaderOptions {
  readonly apiOrigin: string;
  readonly fetch: typeof fetch;
  readonly clock: Clock;
  readonly tab: TabStore;
  readonly bearer?: (() => string | null) | undefined;
  readonly supportSession?: (() => string | null) | undefined;
  readonly handlers: LiveHandlers;
  /** From 0 to 1, for the waits. So a thousand tabs do not come back in the same moment. */
  readonly random?: () => number;
}

const cursorName = 'stream_cursor';
const shortestWait = 1000;
const longestWait = 30_000;
/** The server says something every 25 seconds. After this long with nothing the connection is dead. */
const silentFor = 60_000;
const quietFor = 30_000;
const lateAfter = 10_000;

type End =
  | { readonly kind: 'lost' }
  /** The server said when to come back. */
  | { readonly kind: 'wait'; readonly until: number }
  | { readonly kind: 'over'; readonly refusal: Refusal | null };

export function streamHeaders(options: {
  readonly bearer?: (() => string | null) | undefined;
  readonly supportSession?: (() => string | null) | undefined;
}): Record<string, string> {
  const headers: Record<string, string> = { accept: 'text/event-stream', 'x-superseo-app': '1' };
  const bearer = options.bearer?.();
  if (bearer) headers.authorization = `Bearer ${bearer}`;
  const support = options.supportSession?.();
  if (support) headers['x-superseo-support-session'] = support;
  return headers;
}

export function createLiveReader(options: LiveReaderOptions): LiveReader {
  const { clock, tab, handlers } = options;
  const random = options.random ?? Math.random;
  const store = createStore<LiveState>({ state: 'off' });
  let view: string | null = null;
  let heardAt: Date | null = null;
  let running: AbortController | null = null;
  /** Of the connection that is open, or of the wait before the next one. */
  let current: AbortController | null = null;

  function notLive(stop: AbortSignal): void {
    if (store.get().state === 'connecting') return;
    const since = clock.now().toISOString();
    store.set({ state: 'connecting', since, is_late: false });
    void clock.wait(lateAfter, stop).then(
      () => {
        const now = store.get();
        if (now.state === 'connecting' && now.since === since) store.set({ ...now, is_late: true });
      },
      () => {},
    );
  }

  function take({ id, name, data }: StreamMessage, isResumed: boolean): End | null {
    let body: unknown = null;
    if (data !== '') {
      try {
        body = JSON.parse(data);
      } catch {
        return { kind: 'lost' };
      }
    }
    switch (name) {
      case 'start':
        store.set({ state: 'live' });
        handlers.started(isResumed);
        break;
      case 'event':
        handlers.event(body as LiveEvent);
        break;
      case 'progress':
        handlers.progress(body as { kind: string; id: string });
        break;
      case 'missed':
        handlers.missed();
        break;
      case 'intent':
        handlers.intent(body);
        break;
      case 'view':
        handlers.view(body);
        break;
      case 'ended':
        return { kind: 'over', refusal: body as Refusal | null };
    }
    // After the work, so that what a fault cut short is sent again.
    if (id !== null && id !== '') tab.set(cursorName, id);
    return null;
  }

  async function refusedBy(response: Response, signal: AbortSignal): Promise<End> {
    const body = (await response.json().catch(() => null)) as { refusal?: Refusal } | null;
    if (signal.aborted) return { kind: 'lost' };
    const refusal = body?.refusal ?? null;
    if (response.status === 401 || (refusal !== null && isAboutOrganization(refusal)))
      return { kind: 'over', refusal };
    if (response.status === 404 && view !== null) {
      view = null;
      handlers.viewGone();
      return { kind: 'wait', until: clock.now().getTime() };
    }
    const at = refusal?.next?.retry_at;
    if (at !== undefined) return { kind: 'wait', until: new Date(at).getTime() };
    if (response.status === 403) return { kind: 'over', refusal };
    return { kind: 'lost' };
  }

  async function connect(signal: AbortSignal): Promise<End> {
    const query = new URLSearchParams();
    const after = tab.get(cursorName);
    if (after !== null) query.set('after', after);
    if (view !== null) query.set('view', view);
    const headers = streamHeaders({
      bearer: options.bearer,
      supportSession: options.supportSession,
    });

    const response = await options.fetch(
      `${options.apiOrigin}/v1/stream${query.size === 0 ? '' : `?${query}`}`,
      {
        headers,
        signal,
        cache: 'no-store',
        credentials: options.bearer === undefined ? 'include' : 'omit',
      },
    );
    if (signal.aborted) {
      void response.body?.cancel().catch(() => {});
      return { kind: 'lost' };
    }
    if (!response.ok || response.body === null) return refusedBy(response, signal);

    let end: End | null = null;
    const parser = createStreamParser((message) => {
      end ??= take(message, after !== null);
    });
    const text = new TextDecoder();
    const reader = response.body.getReader();
    const cancel = () => void reader.cancel().catch(() => {});
    signal.addEventListener('abort', cancel, { once: true });
    try {
      for (;;) {
        const silence = new AbortController();
        const part = await Promise.race([
          reader.read(),
          clock.wait(silentFor, silence.signal).then(
            () => null,
            () => null,
          ),
        ]).finally(() => silence.abort());
        if (part === null || part.done || signal.aborted) return { kind: 'lost' };
        heardAt = clock.now();
        parser.push(text.decode(part.value, { stream: true }));
        if (end !== null) return end;
      }
    } finally {
      signal.removeEventListener('abort', cancel);
      cancel();
    }
  }

  /** False when somebody woke it. */
  async function sleep(ms: number, stop: AbortSignal): Promise<boolean> {
    const waiting = new AbortController();
    current = waiting;
    const passOn = () => waiting.abort();
    stop.addEventListener('abort', passOn, { once: true });
    const slept = await clock.wait(ms, waiting.signal).then(
      () => true,
      () => false,
    );
    stop.removeEventListener('abort', passOn);
    return slept;
  }

  async function run(stop: AbortSignal, first: number): Promise<void> {
    let wait = shortestWait;
    if (first > 0) await sleep(first, stop);
    while (!stop.aborted) {
      current = new AbortController();
      const { signal } = current;
      const passOn = () => current?.abort();
      stop.addEventListener('abort', passOn, { once: true });
      let end: End;
      try {
        end = await connect(signal);
      } catch {
        end = { kind: 'lost' };
      }
      stop.removeEventListener('abort', passOn);
      if (stop.aborted) return;
      if (end.kind === 'over') {
        running = null;
        store.set({ state: 'off' });
        handlers.ended(end.refusal);
        return;
      }
      if (store.get().state === 'live') wait = shortestWait;
      notLive(stop);
      handlers.away();
      // Somebody woke it, so there is nothing to wait for.
      if (signal.aborted) {
        wait = shortestWait;
        continue;
      }
      const least =
        end.kind === 'wait'
          ? Math.max(0, end.until - clock.now().getTime())
          : Math.max(shortestWait, wait / 2);
      const spread =
        end.kind === 'wait' ? (least === 0 ? 0 : (wait / 2) * random()) : (wait - least) * random();
      const slept = await sleep(least + spread, stop);
      wait = slept ? Math.min(wait * 2, longestWait) : shortestWait;
    }
  }

  return {
    get: store.get,
    subscribe: store.subscribe,
    get heardAt() {
      return heardAt;
    },
    start(wait = 0) {
      if (running !== null) return;
      running = new AbortController();
      notLive(running.signal);
      void run(running.signal, wait);
    },
    stop() {
      running?.abort();
      running = null;
      view = null;
      heardAt = null;
      tab.remove(cursorName);
      store.set({ state: 'off' });
    },
    wake(force = false) {
      if (running === null) return;
      // A phone that slept holds a connection that the network has long dropped, and nothing tells it so.
      const quiet = heardAt === null ? Number.POSITIVE_INFINITY : clock.now().getTime() - heardAt.getTime();
      if (force || store.get().state !== 'live' || quiet > quietFor) current?.abort();
    },
    setView(id) {
      if (id === view) return;
      view = id;
      if (running !== null) current?.abort();
    },
  };
}
