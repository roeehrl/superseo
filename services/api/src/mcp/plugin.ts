/**
 * `/mcp` on both servers. Chapter 01 sections 2, 6 and 7, chapter 24 section 5.
 *
 * The main server has `/mcp/directory` too: the address that a public directory of connectors is given, with
 * no tool that acts in someone else's web app through the browser.
 *
 * Each request says by its token who calls, and nothing is kept for the next one: no session of the
 * protocol, and every id in a call is checked against the caller again. A foreign `Origin`, a token that has
 * ended and the switch `MCP=off` end a request before its body is read.
 */
import type { PersonAgentCaller } from '@superseo/api-contract/ports';
import { createMcpEndpoint } from '@superseo/mcp';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { directoryPath } from '../oauth/addresses.ts';
import { authenticateAgent, sendChallenge } from '../oauth/index.ts';
import { definePlugin } from '../wiring/define.ts';
import { hostFor } from './host.ts';

/** The error of JSON-RPC, for what is no request of the protocol. */
const wrongRequest = (code: number, message: string) => ({
  jsonrpc: '2.0',
  id: null,
  error: { code, message },
});

const traceparentPattern = /^[\da-f]{2}-([\da-f]{32})-([\da-f]{16})-[\da-f]{2}$/i;
const zeroTraceId = '00000000000000000000000000000000';
const zeroParentId = '0000000000000000';

function validTraceparent(value: string): string | null {
  const trimmed = value.trim();
  const match = traceparentPattern.exec(trimmed);
  if (match === null) return null;
  const [, traceId, parentId] = match;
  if (traceId === zeroTraceId || parentId === zeroParentId) return null;
  return trimmed.toLowerCase();
}

export default definePlugin({
  routes: ['mcp', 'mcp_directory'],
  async register(app, api) {
    const { config, server, log } = api;
    const addresses = [
      { path: '/mcp', directory: false },
      ...(server === 'main' ? [{ path: directoryPath, directory: true }] : []),
    ];
    const callers = new WeakMap<FastifyRequest, PersonAgentCaller>();
    const open = new Set<AbortController>();
    // The server closes when its last request has ended, and a held call would keep it for 50 seconds.
    app.addHook('preClose', async () => {
      for (const stop of open) stop.abort();
    });

    for (const { path, directory } of addresses) {
      const endpoint = createMcpEndpoint({
        server,
        version: config.values.RELEASE,
        directory,
        onError: (error) => log.warn({ error }, 'A request of the MCP endpoint was wrong'),
      });
      app.addHook('onClose', () => endpoint.close());
      app.route({
        method: ['GET', 'POST', 'DELETE'],
        url: path,
        exposeHeadRoute: false,
        async onRequest(request, reply) {
          const agent = await authenticateAgent(api, request);
          if (!agent.ok) return sendChallenge(reply, agent);
          callers.set(request, agent.caller);
        },
        errorHandler(error: Error & { statusCode?: number }, _request: FastifyRequest, reply: FastifyReply) {
          const code = error.statusCode ?? 500;
          if (code < 400 || code >= 500) throw error;
          return reply.code(code).send(wrongRequest(-32700, 'The body is no JSON that this server reads.'));
        },
        async handler(request, reply) {
          const caller = callers.get(request);
          if (caller === undefined) throw new Error('A request came past its sign-in');
          const stop = new AbortController();
          open.add(stop);
          reply.raw.once('close', () => {
            open.delete(stop);
            stop.abort();
          });
          const headers = new Headers();
          for (const [name, value] of Object.entries(request.headers)) {
            // The token was checked, and nothing after this may read it.
            if (value === undefined || name === 'authorization' || name === 'cookie') continue;
            const joined = Array.isArray(value) ? value.join(', ') : value;
            if (name === 'traceparent') {
              const trace = validTraceparent(joined);
              if (trace !== null) headers.set(name, trace);
              continue;
            }
            headers.set(name, joined);
          }
          const asked = new Request(`${config.apiOrigin}${path}`, {
            method: request.method,
            headers,
            signal: stop.signal,
          });
          const answer = await endpoint.answer(asked, hostFor(api, caller), request.body);
          // A stream is told not to be held back by a proxy, and no answer is ever stored.
          const streams = answer.headers.get('content-type')?.startsWith('text/event-stream') === true;
          answer.headers.set('cache-control', streams ? 'no-store, no-transform' : 'no-store');
          return reply.send(answer);
        },
      });
    }
  },
});
