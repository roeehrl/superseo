/**
 * The three addresses of the browser on the main server: `/runner` and `/broker`, where a machine dials in,
 * and the live view of a session. Chapter 24 sections 10 and 11, chapter 25 section 1.
 */
import websocket from '@fastify/websocket';
import { RefusedError, refuse } from '@superseo/api-contract/ops';
import type { ApiCaller } from '@superseo/api-contract/ports';
import { idSchema } from '@superseo/api-contract/primitives';
import {
  type Dialer,
  dialPaths,
  liveModeSchema,
  messageBytesMost,
  subprotocol,
} from '@superseo/browser-protocol';
import { z } from 'zod';
import { type BrokerKeys, brokerKeysOf } from '../domain/browser/broker-keys.ts';
import { createBrokers } from '../domain/browser/brokers.ts';
import { platformHostsOf } from '../domain/browser/port.ts';
import { callerOf, refused } from '../server/operations.ts';
import { definePlugin } from '../wiring/define.ts';
import { createKeeper } from './keeper.ts';
import { createLinks } from './link.ts';
import { createLiveViews } from './live.ts';

const paramsSchema = z.object({ id: idSchema });
const querySchema = z.strictObject({ mode: liveModeSchema.default('watch') });

export interface BrowserPluginOptions {
  /** In the place of the configuration's. */
  readonly brokerKeys?: readonly BrokerKeys[];
}

export const createBrowserPlugin = (options: BrowserPluginOptions = {}) =>
  definePlugin({
    routes: ['runner', 'broker', 'live_browser_view'],
    async register(app, api) {
      // No admin route reaches a session, and one keeper that sees through other policies would undo the first.
      if (api.server !== 'main') return;
      const parts = {
        api,
        brokers: createBrokers(api),
        brokerKeys: options.brokerKeys ?? brokerKeysOf(api.config),
        platformHosts: platformHostsOf(api.config),
      };
      await app.register(websocket, {
        options: {
          maxPayload: messageBytesMost,
          handleProtocols: (offered) => (offered.has(subprotocol) ? subprotocol : false),
        },
      });
      const keeper = createKeeper(parts);
      const links = createLinks(parts, keeper);
      const views = createLiveViews(parts);
      app.addHook('onReady', () => keeper.start());
      // The server closes when its last socket has ended, and a socket ends only when it is told to.
      app.addHook('preClose', async () => {
        await views.stop();
        await links.stop();
        await keeper.stop();
      });

      for (const [dialer, url] of Object.entries(dialPaths) as [Dialer, string][]) {
        app.route({
          method: 'GET',
          url,
          exposeHeadRoute: false,
          handler: async (_request, reply) =>
            reply.code(426).header('upgrade', 'websocket').send({ error: 'A runner dials in here' }),
          wsHandler: (socket, request) => {
            // An address of IPv4 on a socket of IPv6 is the same address.
            const address = request.ip.replace(/^::ffff:(?=\d+\.)/i, '');
            void links.take({ dialer, socket, address });
          },
        });
      }

      app.route({
        method: 'GET',
        url: '/v1/browser-sessions/:id/live',
        exposeHeadRoute: false,
        async handler(request, reply) {
          const params = paramsSchema.safeParse(request.params);
          if (!params.success) throw refuse.notFound('browser session');
          const query = querySchema.safeParse(request.query);
          if (!query.success) throw refuse.invalid('mode', 'The live view takes `mode`: watch or replay.');
          let caller: ApiCaller;
          try {
            caller = await callerOf(request, api, false);
          } catch (error) {
            if (!(error instanceof RefusedError) || error.refusal.reason !== 'expired') throw error;
            return reply.code(401).send(refused(error));
          }
          if (caller.kind !== 'person') {
            throw refuse.never({
              text: 'The live view is for a person. An agent asks for one picture.',
              operation: 'browser.frame_get',
            });
          }
          return views.givePass(caller, params.data.id, query.data.mode);
        },
        wsHandler: async (socket, request) => {
          const { origin } = request.headers;
          const params = paramsSchema.safeParse(request.params);
          const { pass } = request.query as { pass?: unknown };
          // The phone app sends no origin. A page of another site always sends its own.
          const isOurs = origin === undefined || origin === api.config.appOrigin;
          const whose = isOurs && params.success ? await views.usePass(pass, params.data.id) : null;
          if (whose === null) return socket.close(4401, 'no pass');
          await views.take(whose, socket);
        },
      });
    },
  });

export default createBrowserPlugin();
