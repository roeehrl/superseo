/**
 * The answer of a chat while it is written, `GET /v1/chat-runs/:id/stream`: server-sent events.
 *
 *   text       { text }      the next words of the answer
 *   restart    {}            what was shown is void: the agent went on to a call, or another model took over
 *   done       {}            the answer, or why there is none, stands in the thread
 *   ended      { reason }    the session is over, or the thread is not this person's any more
 *
 * It always begins at the first word, so a page that connects again clears what it shows.
 */
import { Readable } from 'node:stream';
import { RefusedError, refuse } from '@superseo/api-contract/ops';
import type { ApiCaller, RateLimit } from '@superseo/api-contract/ports';
import { idSchema } from '@superseo/api-contract/primitives';
import { z } from 'zod';
import { callerKey } from '../../pipeline/who.ts';
import { callerOf, refused } from '../../server/operations.ts';
import { definePlugin } from '../../wiring/define.ts';
import { hubOf } from '../plugin.ts';
import { followChat, readChatRun } from './text.ts';

const paramsSchema = z.object({ id: idSchema });
const opening: RateLimit = { name: 'calls by one person', amount: 600, per_ms: 60_000 };
const message = (name: string, data: unknown): string => `event: ${name}\ndata: ${JSON.stringify(data)}\n\n`;

export default definePlugin({
  routes: ['chat_stream'],
  async register(app, api) {
    const { redis, clock } = api;
    const hub = hubOf(api);
    const open = new Set<AbortController>();
    app.addHook('preClose', async () => {
      for (const stop of open) stop.abort();
    });

    async function* text(parts: ReturnType<typeof followChat>) {
      // The head of the answer leaves with its first bytes, and the first word may be a while away.
      yield ': here\n\n';
      try {
        for await (const part of parts) {
          if (part === null) yield ': here\n\n';
          else {
            const { type, ...rest } = part;
            yield message(type, rest);
          }
        }
      } catch (error) {
        if (error instanceof RefusedError) yield message('ended', error.refusal);
        // The page connects again and reads from the first word.
        else api.log.error({ error }, 'The stream of a chat failed');
      }
    }

    app.route({
      method: 'GET',
      url: '/v1/chat-runs/:id/stream',
      exposeHeadRoute: false,
      async handler(request, reply) {
        let caller: ApiCaller;
        try {
          caller = await callerOf(request, api, false, false);
        } catch (error) {
          if (!(error instanceof RefusedError) || error.refusal.reason !== 'expired') throw error;
          return reply.code(401).send(refused(error));
        }
        const params = paramsSchema.safeParse(request.params);
        const { orgId } = caller;
        if (!params.success || orgId === null) throw refuse.notFound('run');
        const { id: runId } = params.data;
        const taken = await api.ports.rates.take(opening, callerKey(caller));
        if (!taken.ok) throw refuse.limit('Too many streams were opened. Try again later.', taken.retry_at);
        const read = () =>
          hub.reading(caller, async (trx) => {
            const run = await readChatRun(trx, orgId, runId);
            if (run === null) throw refuse.notFound('run');
            return run;
          });
        // Once before the stream begins, so that a refusal is an answer and not a stream that ends.
        await read();

        const stop = new AbortController();
        open.add(stop);
        const end = () => {
          open.delete(stop);
          stop.abort();
        };
        reply.raw.once('close', end);
        if (reply.raw.destroyed) end();
        const parts = followChat({ ...caller, orgId }, { redis, clock, runId, signal: stop.signal, read });
        return reply
          .type('text/event-stream; charset=utf-8')
          .header('cache-control', 'no-cache, no-store, no-transform')
          .header('x-accel-buffering', 'no')
          .send(Readable.from(text(parts), { objectMode: false }));
      },
    });
  },
});
