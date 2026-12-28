/** What the server demands of a request and says to a browser. Chapter 24 sections 3, 4 and 5. */
import {
  backgroundHeader,
  charactersHeader,
  partHeader,
  refuse,
  type Server,
} from '@superseo/api-contract/ops';
import type { FastifyInstance, FastifyRequest } from 'fastify';

/** The cookie of a session. `__Host-` makes a browser keep it to this host, over HTTPS only. */
export const sessionCookie = (server: Server): string =>
  server === 'main' ? '__Host-superseo_session' : '__Host-superseo_admin_session';

/** Only the app's own page can set it: a form or an image of another site cannot. Its value is `1`. */
export const appHeader = 'x-superseo-app';
/** The id of the "View as" session of the admin app. */
export const supportHeader = 'x-superseo-support-session';
/** The organization that a page believes its session is in; refused with `needs: 'organization'` on mismatch. */
export const organizationHeader = 'x-superseo-organization';

const allowedHeaders = [
  'content-type',
  'authorization',
  appHeader,
  supportHeader,
  organizationHeader,
  backgroundHeader,
  partHeader,
  charactersHeader,
  'last-event-id',
];

export function cookieOf(request: FastifyRequest, name: string): string | undefined {
  for (const pair of (request.headers.cookie ?? '').split(';')) {
    const at = pair.indexOf('=');
    if (at > 0 && pair.slice(0, at).trim() === name) return pair.slice(at + 1).trim();
  }
  return undefined;
}

export function bearerOf(request: FastifyRequest): string | undefined {
  return /^Bearer ([^\s]+)$/i.exec(request.headers.authorization ?? '')?.[1];
}

/**
 * A request with the cookie that changes something needs the app's header and the app's `Origin`. A foreign
 * page can send none of these together.
 */
export function checkSameApp(request: FastifyRequest, appOrigin: string, changes: boolean): void {
  const { origin } = request.headers;
  const foreign = origin !== undefined && origin !== appOrigin;
  if (foreign || (changes && (origin === undefined || request.headers[appHeader] !== '1'))) {
    throw refuse.invalid('origin', "This request did not come from the app's own page.");
  }
}

/** Another page of the same address may set its own: the header that is there stays. */
const always: Readonly<Record<string, string>> = {
  'strict-transport-security': 'max-age=63072000; includeSubDomains',
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
  'content-security-policy':
    "default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
  'x-frame-options': 'DENY',
  'cross-origin-opener-policy': 'same-origin',
  'cross-origin-resource-policy': 'same-site',
  'permissions-policy': 'camera=(), geolocation=(), microphone=(), payment=()',
  'cache-control': 'no-store',
};

/** Security headers on every answer, and cross-origin reading for the one app of this server. */
export function guardResponses(app: FastifyInstance, appOrigin: string): void {
  app.addHook('onRequest', async (request, reply) => {
    reply.header('vary', 'Origin');
    if (request.headers.origin !== appOrigin) return;
    reply.header('access-control-allow-origin', appOrigin);
    reply.header('access-control-allow-credentials', 'true');
    reply.header('access-control-expose-headers', 'x-request-id, retry-after');
    if (request.method === 'OPTIONS' && request.headers['access-control-request-method'] !== undefined) {
      return reply
        .header('access-control-allow-methods', 'GET, POST, DELETE')
        .header('access-control-allow-headers', allowedHeaders.join(', '))
        .header('access-control-max-age', '600')
        .code(204)
        .send();
    }
  });
  app.addHook('onSend', async (_request, reply) => {
    for (const [name, value] of Object.entries(always)) if (!reply.hasHeader(name)) reply.header(name, value);
  });
}
