/**
 * The page's event stream, `GET /v1/stream`, on both servers: server-sent events. Chapter 01 section 8.
 *
 *   start      { cursor }                 the stream is open, and everything after the cursor will come
 *   event      an event, its id the number     Last-Event-ID, or ?after=, goes on from there
 *   missed     { cursor }                 older than the kept window: read the state again
 *   progress   { kind, id }               a record whose work went on: read it again
 *   intent     { ... }                    with ?view=: what an agent asks of this tab
 *   view       { link, stopped }          with ?view=: the agent bar changed
 *   ended      { reason }                 the session is over, or the role or a switch does not allow it
 */
import { Readable } from 'node:stream';
import { RefusedError, refuse } from '@superseo/api-contract/ops';
import type { ApiCaller, RateLimit } from '@superseo/api-contract/ports';
import { idSchema } from '@superseo/api-contract/primitives';
import { z } from 'zod';
import { callerKey } from '../pipeline/who.ts';
import { callerOf, refused } from '../server/operations.ts';
import { type Api, definePlugin } from '../wiring/define.ts';
import { beatMs, createHub, type Hub, type StreamItem } from './hub.ts';
import { createViews, ownerOf, type PageMessage } from './views.ts';

const querySchema = z.strictObject({
  after: z.coerce.number().int().min(0).optional(),
  view: idSchema.optional(),
});
const numberSchema = z.coerce.number().int().min(0);

/** Shared with the calls: a page that opens streams again and again runs into the same limit. */
const opening: RateLimit = { name: 'calls by one person', amount: 600, per_ms: 60_000 };

const hubs = new WeakMap<object, Hub>();
/** The hub of a running server, for its plugins: superseo_watch and superseo_wait. */
export function hubOf(api: Api): Hub {
  let hub = hubs.get(api);
  if (hub === undefined) {
    const { database, redis, clock, ids, config } = api;
    hub = createHub({ database, redis, clock, ids, hard: config.hard });
    hubs.set(api, hub);
  }
  return hub;
}

const message = (name: string, data: unknown, id?: number): string =>
  `${id === undefined ? '' : `id: ${id}\n`}event: ${name}\ndata: ${JSON.stringify(data)}\n\n`;

/** One item in the form of the protocol. JSON holds no line break, so one `data` line is enough. */
export function written(item: StreamItem): string {
  switch (item.kind) {
    case 'start':
      return `retry: 2000\n${message('start', { cursor: item.cursor }, item.cursor)}`;
    case 'event':
      return message('event', item.event, item.event.number);
    case 'cursor':
      // No data, so nothing is dispatched. The browser keeps the id for its next connection.
      return `id: ${item.cursor}\n\n`;
    case 'missed':
      return message('missed', { cursor: item.cursor }, item.cursor);
    case 'progress':
      return message('progress', item.record);
    case 'page': {
      const { type, ...rest } = item.message as PageMessage;
      return message(type, rest);
    }
    case 'beat':
      return ': here\n\n';
  }
}

export default definePlugin({
  routes: ['event_stream'],
  async register(app, api) {
    const hub = hubOf(api);
    const views = createViews(api);
    const open = new Set<AbortController>();
    // The server closes when its last request has ended, and a stream ends only when it is told to.
    app.addHook('preClose', async () => {
      for (const stop of open) stop.abort();
    });

    async function* text(caller: ApiCaller, items: AsyncGenerator<StreamItem>, viewId: string | undefined) {
      const owner = ownerOf(caller);
      let touched = api.clock.now().getTime();
      try {
        for await (const item of items) {
          if (viewId !== undefined && owner !== null && api.clock.now().getTime() - touched >= beatMs) {
            touched = api.clock.now().getTime();
            await views.touch(owner, viewId);
          }
          yield written(item);
        }
      } catch (error) {
        if (!(error instanceof RefusedError)) {
          // The page connects again from its last number.
          api.log.error({ error }, 'An event stream failed');
          return;
        }
        yield message('ended', error.refusal);
      }
    }

    app.route({
      method: 'GET',
      url: '/v1/stream',
      exposeHeadRoute: false,
      async handler(request, reply) {
        let caller: ApiCaller;
        try {
          // A page that only stands open connects again by itself.
          caller = await callerOf(request, api, false, false);
        } catch (error) {
          if (!(error instanceof RefusedError) || error.refusal.reason !== 'expired') throw error;
          return reply.code(401).send(refused(error));
        }
        const query = querySchema.safeParse(request.query);
        if (!query.success) {
          const field = query.error.issues[0]?.path.join('.') || 'query';
          throw refuse.invalid(field, 'The stream takes `after`, the number of an event, and `view`.');
        }
        const taken = await api.ports.rates.take(opening, callerKey(caller));
        if (!taken.ok) throw refuse.limit('Too many streams were opened. Try again later.', taken.retry_at);
        const { view } = query.data;
        const owner = ownerOf(caller);
        if (view !== undefined && (owner === null || (await views.get(owner, view)) === null)) {
          throw refuse.notFound('view');
        }
        // Read once before the stream begins, so that a refusal is an answer and not a stream that ends.
        await hub.newest(caller);
        const last = numberSchema.safeParse(request.headers['last-event-id'] || undefined);
        const after = last.success ? last.data : query.data.after;

        const stop = new AbortController();
        open.add(stop);
        // Told by the connection and not by the body: the body closes only when its wait is over.
        const end = () => {
          open.delete(stop);
          stop.abort();
        };
        reply.raw.once('close', end);
        if (reply.raw.destroyed) end();
        const items = hub.stream(caller, { after, signal: stop.signal, viewId: view });
        const body = Readable.from(text(caller, items, view), { objectMode: false });
        return reply
          .type('text/event-stream; charset=utf-8')
          .header('cache-control', 'no-cache, no-store, no-transform')
          .header('x-accel-buffering', 'no')
          .send(body);
      },
    });
  },
});
