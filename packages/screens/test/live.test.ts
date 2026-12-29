/** The stream of a tab: what it says, and how it comes back. Chapter 05 section 2. */
import { createTestClock } from '@superseo/testing/clock';
import { describe, expect, it, vi } from 'vitest';
import { concerns, type EventPattern } from '../src/data/events.ts';
import { createLiveReader, type LiveHandlers } from '../src/live/reader.ts';
import { createStreamParser, type StreamMessage } from '../src/live/sse.ts';

const turns = async () => {
  for (let turn = 0; turn < 12; turn += 1) await new Promise((resolve) => setImmediate(resolve));
};

describe('the parser', () => {
  const read = (...chunks: string[]) => {
    const found: StreamMessage[] = [];
    const parser = createStreamParser((message) => found.push(message));
    for (const chunk of chunks) parser.push(chunk);
    return found;
  };
  it('joins what arrives in pieces, whatever the line ends', () => {
    expect(read('id: 7\nevent: ev', 'ent\ndata: {"a"', ':1}\n', '\n')).toMatchObject([
      { id: '7', name: 'event', data: '{"a":1}' },
    ]);
    expect(read('event: x\r\ndata: 1\r', '\n\r\n')).toMatchObject([{ name: 'x', data: '1' }]);
  });
  it('joins two lines of data, and passes over a comment', () => {
    expect(read(': still here\n\ndata: a\ndata: b\n\n')).toMatchObject([{ data: 'a\nb' }]);
  });
  it('gives nothing of a message that is not whole', () => {
    expect(read('event: x\ndata: 1\n')).toEqual([]);
  });
});

function world(random: () => number = () => 1) {
  const clock = createTestClock();
  const tab = new Map<string, string>();
  const calls: { url: URL; headers: Record<string, string> }[] = [];
  const answers: (() => Response | Promise<Response>)[] = [];
  let open: ReadableStreamDefaultController<Uint8Array> | null = null;
  const encoder = new TextEncoder();
  const streaming = () =>
    new Response(
      new ReadableStream<Uint8Array>({
        start(controller) {
          open = controller;
          controller.enqueue(encoder.encode('event: start\ndata: {}\n\n'));
        },
      }),
    );
  const refusing = (status: number, refusal: object) => () =>
    new Response(JSON.stringify({ status: 'refused', refusal }), { status });
  const handlers = {
    event: vi.fn<LiveHandlers['event']>(),
    progress: vi.fn<LiveHandlers['progress']>(),
    missed: vi.fn<LiveHandlers['missed']>(),
    intent: vi.fn<LiveHandlers['intent']>(),
    view: vi.fn<LiveHandlers['view']>(),
    started: vi.fn<LiveHandlers['started']>(),
    away: vi.fn(),
    ended: vi.fn<LiveHandlers['ended']>(),
    viewGone: vi.fn<LiveHandlers['viewGone']>(),
  };
  const reader = createLiveReader({
    apiOrigin: 'https://api.superseo.test',
    fetch: (async (url: string, init: RequestInit) => {
      calls.push({ url: new URL(url), headers: init.headers as Record<string, string> });
      const next = answers.shift();
      return next === undefined ? streaming() : next();
    }) as unknown as typeof fetch,
    clock,
    tab: {
      get: (name) => tab.get(name) ?? null,
      set: (name, value) => void tab.set(name, value),
      remove: (name) => void tab.delete(name),
    },
    handlers,
    random,
  });
  const lost = () => {
    throw new TypeError('Failed to fetch');
  };
  return {
    clock,
    tab,
    calls,
    answers,
    handlers,
    reader,
    lost,
    refusing,
    async send(text: string) {
      open?.enqueue(encoder.encode(text));
      await turns();
    },
    async drop() {
      open?.close();
      await turns();
    },
    async start() {
      reader.start();
      await turns();
    },
    async pass(ms: number) {
      await clock.advance(ms);
      await turns();
    },
  };
}

describe('the reader', () => {
  it('says what came, and remembers how far it was read', async () => {
    const { start, send, handlers, tab, reader } = world();
    await start();
    expect(reader.get()).toEqual({ state: 'live' });
    await send(
      'id: 12\nevent: event\ndata: {"name":"lesson.applied"}\n\nevent: progress\ndata: {"kind":"runs","id":"r"}\n\n',
    );
    await send(
      'event: missed\ndata: {}\n\nevent: intent\ndata: {"id":"i"}\n\nevent: view\ndata: {"id":"v"}\n\n',
    );
    expect(handlers.event).toHaveBeenCalledWith({ name: 'lesson.applied' });
    expect(handlers.progress).toHaveBeenCalledWith({ kind: 'runs', id: 'r' });
    expect(handlers.missed).toHaveBeenCalledOnce();
    expect(handlers.intent).toHaveBeenCalledWith({ id: 'i' });
    expect(handlers.view).toHaveBeenCalledWith({ id: 'v' });
    expect([...tab.values()]).toEqual(['12']);
  });

  it('comes back after a while, from where it was, and is late after ten seconds', async () => {
    const { start, send, drop, pass, answers, lost, calls, reader } = world();
    await start();
    await send('id: 12\nevent: event\ndata: {}\n\n');
    answers.push(lost, lost, lost, lost);
    await drop();
    expect(reader.get()).toMatchObject({ state: 'connecting', is_late: false });
    await pass(1000);
    expect(calls).toHaveLength(2);
    expect(calls[1]?.url.searchParams.get('after')).toBe('12');
    // Twice as long each time.
    await pass(1999);
    expect(calls).toHaveLength(2);
    await pass(1);
    expect(calls).toHaveLength(3);
    await pass(7000);
    expect(reader.get()).toMatchObject({ state: 'connecting', is_late: true });
    await pass(60_000);
    expect(reader.get()).toEqual({ state: 'live' });
  });

  it('opens a connection again that has said nothing for a minute', async () => {
    const { start, pass, calls } = world();
    await start();
    await pass(60_000);
    await pass(1000);
    expect(calls).toHaveLength(2);
  });

  it('is woken at once when the person is back, and is left alone while it lives', async () => {
    const { start, drop, answers, lost, calls, reader } = world();
    await start();
    reader.wake();
    await turns();
    expect(calls).toHaveLength(1);
    answers.push(lost);
    await drop();
    reader.wake();
    await turns();
    expect(calls).toHaveLength(2);
    reader.wake();
    await turns();
    expect(calls).toHaveLength(3);
    expect(reader.get()).toEqual({ state: 'live' });
  });

  it('never backs off below one second even at minimum jitter', async () => {
    const { start, drop, pass, answers, lost, calls } = world(() => 0);
    await start();
    answers.push(lost);
    await drop();
    await pass(999);
    expect(calls).toHaveLength(1);
    await pass(1);
    expect(calls).toHaveLength(2);
  });

  it('reopens immediately when woken with force even after recent data', async () => {
    const { start, send, calls, reader } = world();
    await start();
    await send(': heartbeat\n\n');
    reader.wake();
    await turns();
    expect(calls).toHaveLength(1);
    reader.wake(true);
    await turns();
    expect(calls).toHaveLength(2);
  });

  it('ends with the session', async () => {
    const { start, send, pass, handlers, calls, reader } = world();
    await start();
    await send('event: ended\ndata: {"reason":"expired"}\n\n');
    expect(handlers.ended).toHaveBeenCalledWith({ reason: 'expired' });
    await pass(60_000);
    expect(calls).toHaveLength(1);
    expect(reader.get()).toEqual({ state: 'off' });

    const other = world();
    other.answers.push(other.refusing(401, { reason: 'expired' }));
    await other.start();
    expect(other.handlers.ended).toHaveBeenCalledOnce();
    expect(other.reader.get()).toEqual({ state: 'off' });
  });

  it('waits as long as the server says', async () => {
    const { start, answers, refusing, pass, calls } = world();
    answers.push(
      refusing(429, { reason: 'limit', next: { text: '', retry_at: '2027-01-12T09:05:00.000Z' } }),
    );
    await start();
    await pass(4 * 60_000);
    expect(calls).toHaveLength(1);
    await pass(2 * 60_000);
    expect(calls).toHaveLength(2);
  });

  it('is opened again with the view of the tab, and without one that is gone', async () => {
    const { start, reader, answers, refusing, calls, handlers } = world();
    await start();
    answers.push(refusing(404, { reason: 'not_found' }));
    reader.setView('v1');
    await turns();
    expect(calls[1]?.url.searchParams.get('view')).toBe('v1');
    expect(handlers.viewGone).toHaveBeenCalledOnce();
    expect(calls[2]?.url.searchParams.has('view')).toBe(false);
    expect(reader.get()).toEqual({ state: 'live' });
  });

  it('calls started(false) when setView aborts an initial stream with no cursor', async () => {
    const { start, reader, calls, handlers, tab } = world();
    await start();
    expect(tab.size).toBe(0);
    expect(handlers.started).toHaveBeenCalledTimes(1);
    expect(handlers.started).toHaveBeenLastCalledWith(false);
    reader.setView('v1');
    await turns();
    expect(calls).toHaveLength(2);
    expect(calls[1]?.url.searchParams.get('view')).toBe('v1');
    expect(calls[1]?.url.searchParams.has('after')).toBe(false);
    expect(handlers.started).toHaveBeenCalledTimes(2);
    expect(handlers.started).toHaveBeenLastCalledWith(false);
    expect(reader.get()).toEqual({ state: 'live' });
  });

  it('discards a stale refused response when setView aborts while fetch is pending', async () => {
    let releaseFirst!: (response: Response) => void;
    const { start, reader, answers, refusing, calls, handlers } = world();
    answers.push(
      () =>
        new Promise<Response>((resolve) => {
          releaseFirst = resolve;
        }),
    );
    await start();
    expect(calls).toHaveLength(1);
    reader.setView('v1');
    releaseFirst(refusing(401, { reason: 'expired' })());
    await turns();
    expect(handlers.ended).not.toHaveBeenCalled();
    expect(handlers.viewGone).not.toHaveBeenCalled();
    expect(calls).toHaveLength(2);
    expect(calls[1]?.url.searchParams.get('view')).toBe('v1');
    expect(handlers.started).toHaveBeenCalledWith(false);
    expect(reader.get()).toEqual({ state: 'live' });
  });

  it('forgets its place when it stops', async () => {
    const { start, send, reader, tab } = world();
    await start();
    await send('id: 12\nevent: event\ndata: {}\n\n');
    reader.stop();
    expect(tab.size).toBe(0);
    expect(reader.get()).toEqual({ state: 'off' });
  });
});

describe('event patterns', () => {
  it('matches operation group patterns such as billing.*', () => {
    const events: readonly EventPattern[] = ['billing.*'];
    expect(concerns({ events }, { name: 'billing.plan_change' })).toBe(true);
    expect(concerns({ events }, { name: 'billing.cancel' })).toBe(true);
    expect(concerns({ events }, { name: 'billing.portal_open' })).toBe(true);
    expect(concerns({ events }, { name: 'draft.created' })).toBe(false);
    expect(concerns({ events }, { name: 'billing_other.changed' })).toBe(false);
  });
});
