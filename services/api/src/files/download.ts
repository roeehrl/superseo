/**
 * `/v1/files/:id`: the bytes, for the caller's own credential. Unlike a signed address it gives nothing to
 * whoever it is passed on to. The person's cookie or the agent's token is checked on every request, then the
 * role, and the reading is logged. Chapter 01 section 2, chapter 20 section 5, chapter 24 section 2.
 */
import { Readable } from 'node:stream';
import { RefusedError, refuse } from '@superseo/api-contract/ops';
import type { ApiCaller } from '@superseo/api-contract/ports';
import { idSchema, type Refusal } from '@superseo/api-contract/primitives';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { authenticateAgent, sendChallenge } from '../oauth/index.ts';
import { databaseCaller } from '../pipeline/who.ts';
import { bearerOf, checkSameApp, cookieOf, sessionCookie } from '../server/security.ts';
import type { Api } from '../wiring/define.ts';
import { type FileCall, type FoundFile, fileFor, logReading } from './access.ts';
import { platformFile } from './platform.ts';
import { contentDisposition } from './store.ts';

/** Shown in the page. Every other type is saved, so that nothing of a file runs on the platform's origin. */
const shownInline = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
  'video/mp4',
  'video/webm',
]);

const statusOf: Readonly<Partial<Record<Refusal['reason'], number>>> = {
  expired: 410,
  role: 403,
  scope: 403,
  invalid: 403,
  not_found: 404,
  state: 409,
};

/** The admin app never reads a customer's file (24 section 12), so it looks for the platform's own alone. */
async function lookUp(api: Api, caller: ApiCaller, id: string): Promise<FoundFile> {
  if (api.server === 'admin') {
    const file = await platformFile(api, caller, id);
    if (file === null) throw refuse.notFound('file');
    return file;
  }
  const { orgId } = caller;
  if (orgId === null) throw refuse.notFound('file');
  return api.database.transaction(databaseCaller(caller, orgId), async (trx) => {
    const call: FileCall = {
      trx,
      caller,
      orgId,
      clock: api.clock,
      files: api.ports.files,
      operation: null,
    };
    const file = await fileFor(call, id);
    if (file.state === 'ready') await logReading(call, file);
    return file;
  });
}

/** The caller of the request, or null when the answer of a failed sign-in was sent. */
async function callerOf(api: Api, request: FastifyRequest, reply: FastifyReply): Promise<ApiCaller | null> {
  if (bearerOf(request) !== undefined) {
    const agent = await authenticateAgent(api, request);
    if (agent.ok) return agent.caller;
    sendChallenge(reply, agent);
    return null;
  }
  checkSameApp(request, api.config.appOrigin, false);
  const value = cookieOf(request, sessionCookie(api.server));
  // A picture on a screen that an agent opened is fetched the same way as one that the person opened.
  return api.identify({ kind: 'session', value: value ?? '' }, { counts: false });
}

export function registerDownloads(app: FastifyInstance, api: Api): void {
  app.route<{ Params: { id: string } }>({
    method: ['GET', 'HEAD'],
    url: '/v1/files/:id',
    exposeHeadRoute: false,
    async handler(request, reply) {
      try {
        const caller = await callerOf(api, request, reply);
        if (caller === null) return reply;
        const { id } = request.params;
        if (!idSchema.safeParse(id).success) throw refuse.notFound('file');
        const file = await lookUp(api, caller, id);
        if (file.state !== 'ready') throw refuse.state(file.state, 'There is nothing to download.');

        const inline = shownInline.has(file.content_type);
        reply
          .header('content-type', file.content_type)
          .header('content-disposition', contentDisposition(file.name, inline ? 'inline' : 'attachment'))
          .header('content-security-policy', "default-src 'none'; sandbox; frame-ancestors 'none'");
        if (request.method === 'HEAD') {
          if (file.size_bytes !== null) reply.header('content-length', String(file.size_bytes));
          return reply.send();
        }
        const stored = await api.ports.files.get(file.key);
        if (stored === null) throw new Error(`The file store has nothing under the key of file ${file.id}`);
        reply.header('content-length', String(stored.size_bytes));
        return reply.send(Readable.from(stored.body));
      } catch (error) {
        if (!(error instanceof RefusedError)) throw error;
        const { reason } = error.refusal;
        // A caller with no session is told to sign in, and everyone else why not.
        const signedOut = reason === 'expired' && error.refusal.next?.screen === 'SignIn';
        return reply
          .code(signedOut ? 401 : (statusOf[reason] ?? 403))
          .send({ status: 'refused', refusal: error.refusal });
      }
    },
  });
}
