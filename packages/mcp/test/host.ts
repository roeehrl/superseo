/** A platform with no server behind it: each operation answers what the test says. */
import { RefusedError } from '@superseo/api-contract/ops';
import type { Answer, Clock } from '@superseo/api-contract/primitives';
import { createTestIds } from '@superseo/testing';
import type { HubEvent, HubPage, HubReads, McpHost, OperationCall } from '../src/host.ts';
import { createMcpEndpoint } from '../src/index.ts';
import { connectOfficialClient } from '../src/testing.ts';

type Reply = (call: OperationCall) => unknown;

export interface TestEvent extends HubEvent {
  readonly record: { readonly kind: string; readonly id: string };
  readonly [field: string]: unknown;
}

export interface Platform {
  readonly host: McpHost;
  readonly calls: OperationCall[];
  readonly logged: { tool: string; outcome: string }[];
  /** Why each logged refusal was one. */
  readonly reasons: string[];
  readonly faults: unknown[];
  readonly clock: Clock;
  /** The data of an operation, or a whole answer, or a refusal that is thrown. */
  answers(replies: Readonly<Record<string, Reply | object>>): void;
  /** Writes an event and wakes whoever waits. */
  emit(event: { name: string; record: { kind: string; id: string }; product_id?: string }): number;
  /** What happens at a moment, in milliseconds from now, while a call is held. */
  later(ms: number, act: () => void): void;
  names(): string[];
}

const start = Date.parse('2027-01-12T09:00:00.000Z');

/** Time jumps to the next thing that happens as soon as somebody waits for it. */
export function createPlatform(options: Partial<McpHost> = {}): Platform {
  let time = start;
  let planned: { at: number; act: () => void }[] = [];
  const calls: OperationCall[] = [];
  const logged: Platform['logged'] = [];
  const reasons: string[] = [];
  const faults: unknown[] = [];
  const events: TestEvent[] = [];
  const replies = new Map<string, Reply | object>();
  const newest = () => events.at(-1)?.number ?? 100;

  function pass(until: number, stop: () => boolean): void {
    for (;;) {
      const next = planned.filter((entry) => entry.at <= until).sort((a, b) => a.at - b.at)[0];
      if (next === undefined) break;
      planned = planned.filter((entry) => entry !== next);
      time = Math.max(time, next.at);
      next.act();
      if (stop()) return;
    }
    time = Math.max(time, until);
  }

  const clock: Clock = {
    now: () => new Date(time),
    async wait(ms, signal) {
      signal?.throwIfAborted();
      pass(time + ms, () => false);
    },
  };
  const matches = (wanted: string, name: string) =>
    wanted.endsWith('.*') ? name.startsWith(wanted.slice(0, -1)) : wanted === name;
  function page(request: Partial<Parameters<HubReads['watch']>[1]> & { after: number }): HubPage {
    const { after, names, records, productId, limit = 100 } = request;
    if (after > newest()) return { missed: true, events: [], cursor: newest(), more: false };
    const found = events.filter(
      (event) =>
        event.number > after &&
        (names === undefined || names.some((name) => matches(name, event.name))) &&
        (records === undefined ||
          records.some(({ kind, id }) => kind === event.record.kind && id === event.record.id)) &&
        (productId === undefined || productId === event.product_id),
    );
    const more = found.length > limit;
    const shown = found.slice(0, limit);
    return { missed: false, events: shown, cursor: more ? (shown.at(-1)?.number ?? after) : newest(), more };
  }
  /** The hub of services/api in a few lines: woken by every event, and looking every 5 seconds. */
  const hub: HubReads = {
    async watch(_orgId, { after = newest(), forMs, ...rest }) {
      const ends = time + forMs;
      for (;;) {
        const found = page({ after, ...rest });
        if (found.missed || found.events.length > 0 || time >= ends) return found;
        pass(ends, () => newest() > found.cursor);
      }
    },
    async follow({ records, read, after = newest(), forMs, onLine }) {
      const ends = time + forMs;
      const lines: string[] = [];
      let cursor = after;
      for (;;) {
        for (const event of page({ after: cursor, records }).events) {
          lines.push(event.name);
          onLine?.(event.name);
        }
        cursor = newest();
        const { done, value } = await read();
        if (done || time >= ends) return { done, value, lines, cursor };
        pass(Math.min(time + 5000, ends), () => newest() > cursor);
      }
    },
  };
  const host: McpHost = {
    server: 'main',
    level: 'operate',
    origin: 'https://app.superseo.example',
    clock,
    ids: createTestIds(3),
    async call(request) {
      calls.push(request);
      const reply = replies.get(request.operation);
      if (reply === undefined) throw new Error(`No answer for ${request.operation}`);
      try {
        const value = typeof reply === 'function' ? reply(request) : reply;
        return (
          typeof value === 'object' && value !== null && 'status' in value
            ? value
            : { status: 'ok', data: value }
        ) as Answer<unknown>;
      } catch (error) {
        if (error instanceof RefusedError) return { status: 'refused', refusal: error.refusal };
        throw error;
      }
    },
    cut: (answer) => answer,
    async logTool(row) {
      logged.push({ tool: row.tool, outcome: row.outcome });
      if (row.refusal !== undefined) reasons.push(row.refusal.reason);
    },
    fault: (error) => faults.push(error),
    showing: async () => 'checkpoints',
    takeCall: async () => undefined,
    hub,
    fetchFile: async () => null,
    ...options,
  };
  return {
    host,
    calls,
    logged,
    reasons,
    faults,
    clock,
    answers(more) {
      for (const [name, reply] of Object.entries(more)) replies.set(name, reply);
    },
    emit(event) {
      const number = newest() + 1;
      events.push({ ...event, number });
      return number;
    },
    later: (ms, act) => planned.push({ at: time + ms, act }),
    names: () => calls.map((call) => call.operation),
  };
}

export interface Told {
  readonly isError: boolean;
  // biome-ignore lint/suspicious/noExplicitAny: a test reads whatever the tool answered
  readonly answer: any;
  readonly texts: string[];
  readonly images: { data: string; mimeType: string }[];
}

/** The official client, connected to the endpoint of this platform. */
export async function connect(platform: Platform, age: 'new' | 'old' = 'new', directory = false) {
  const endpoint = createMcpEndpoint({
    server: platform.host.server,
    version: 'test',
    directory,
    onError: (error) => platform.faults.push(error),
  });
  const client = await connectOfficialClient({
    url: 'https://api.superseo.example/mcp',
    age,
    fetch: (url, init) => endpoint.answer(new Request(url, init), platform.host),
  });
  return {
    client,
    async use(name: string, input: Record<string, unknown> = {}, onprogress?: (message?: string) => void) {
      const result = await client.callTool(
        { name, arguments: input },
        onprogress === undefined ? {} : { onprogress: (progress) => onprogress(progress.message) },
      );
      const texts = result.content.flatMap((block) => (block.type === 'text' ? [block.text] : []));
      const images = result.content.flatMap((block) => (block.type === 'image' ? [block] : []));
      return { isError: result.isError === true, answer: result.structuredContent, texts, images } as Told;
    },
  };
}
