/**
 * The sign-in of coding agents, on both servers: OAuth 2.1 with PKCE. Chapter 24 section 5.
 *
 *   /.well-known/oauth-protected-resource[/mcp[/directory]]   where the endpoint's tokens come from
 *   /.well-known/oauth-authorization-server       how they are asked for
 *   /oauth/register                               a client registers itself
 *   /oauth/authorize                              the approval page (authorize.ts)
 *   /oauth/token                                  a code or a refresh token for tokens (grants.ts)
 *
 * The person's yes and no are `mcp.login_approve` and `mcp.login_refuse`, and go through the pipeline.
 */
import { RefusedError } from '@superseo/api-contract/ops';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { networkOf } from '../auth/network.ts';
import { definePlugin, type Plugin } from '../wiring/define.ts';
import { directoryPath } from './addresses.ts';
import { fieldsOf, perAddress, registerAuthorize } from './authorize.ts';
import { createClients } from './clients.ts';
import { createDocumentReader, type ReadDocument } from './document.ts';
import { OauthError } from './error.ts';
import { createGrants } from './grants.ts';
import { directoryMetadataPath, resourceMetadata, resourceMetadataPath, serverMetadata } from './metadata.ts';

const tokenLimit = perAddress('token requests from one network address');
const registerLimit = perAddress('registrations from one network address');
const bodyLimit = 64 * 1024;

export interface OauthPluginOptions {
  /** Reads the metadata document of a client from the open internet. */
  readonly readDocument?: ReadDocument;
}

export const createOauthPlugin = (options: OauthPluginOptions = {}): Plugin =>
  definePlugin({
    routes: ['oauth', 'oauth_metadata'],
    async register(app, api) {
      const { server, config, database, clock, ids } = api;
      const readDocument = options.readDocument ?? createDocumentReader();
      const clients = createClients({ server, database, clock, ids, readDocument });
      const grants = createGrants(api);

      app.addContentTypeParser(
        'application/x-www-form-urlencoded',
        { parseAs: 'string', bodyLimit },
        (_request, body, done) => {
          const fields: Record<string, string | string[]> = Object.create(null);
          for (const [name, value] of new URLSearchParams(String(body))) {
            // Two of one name stay two, so that `fieldsOf` refuses them.
            fields[name] = name in fields ? [fields[name] ?? '', value].flat() : value;
          }
          done(null, fields);
        },
      );

      for (const path of ['/.well-known/oauth-protected-resource', resourceMetadataPath]) {
        app.get(path, async () => resourceMetadata(server, config.apiOrigin));
      }
      if (server === 'main') {
        app.get(directoryMetadataPath, async () =>
          resourceMetadata(server, config.apiOrigin, `${config.apiOrigin}${directoryPath}`),
        );
      }
      app.get('/.well-known/oauth-authorization-server', async () =>
        serverMetadata(server, config.apiOrigin),
      );

      registerAuthorize(app, api, { clients, grants });

      /** An endpoint that a program calls: its refusals are in the words of RFC 6749 section 5.2. */
      const forPrograms =
        (
          limit: ReturnType<typeof perAddress>,
          work: (request: FastifyRequest, reply: FastifyReply) => Promise<unknown>,
        ) =>
        async (request: FastifyRequest, reply: FastifyReply) => {
          const taken = await api.ports.rates.take(limit, networkOf(request.ip));
          if (!taken.ok) {
            return reply.code(429).header('retry-after', taken.retry_at.toUTCString()).send({
              error: 'temporarily_unavailable',
              error_description: 'Too many requests. Wait a minute.',
            });
          }
          try {
            return await work(request, reply);
          } catch (error) {
            if (!(error instanceof OauthError)) throw error;
            return reply
              .code(error.code === 'invalid_client' ? 401 : 400)
              .send({ error: error.code, error_description: error.message });
          }
        };

      /** A body that cannot be read never reaches the handler. */
      const errorHandler = (
        error: Error & { statusCode?: number },
        _request: FastifyRequest,
        reply: FastifyReply,
      ) => {
        const code = error.statusCode ?? 500;
        if (error instanceof RefusedError || code < 400 || code >= 500) throw error;
        return reply.code(code).send({ error: 'invalid_request', error_description: error.message });
      };

      app.post(
        '/oauth/register',
        { bodyLimit, errorHandler },
        forPrograms(registerLimit, async (request, reply) =>
          reply.code(201).send(await clients.register(request.body)),
        ),
      );

      app.post(
        '/oauth/token',
        { bodyLimit, errorHandler },
        forPrograms(tokenLimit, async (request, reply) => {
          const asked = fieldsOf(request.body);
          const need = (name: string): string => {
            const value = asked[name];
            if (value === undefined || value === '') {
              throw new OauthError('invalid_request', `${name} is missing.`);
            }
            return value;
          };
          const grantType = need('grant_type');
          if (grantType !== 'authorization_code' && grantType !== 'refresh_token') {
            throw new OauthError(
              'unsupported_grant_type',
              'grant_type is authorization_code or refresh_token.',
            );
          }
          const clientId = need('client_id');
          if ((await clients.known(clientId)) === undefined) {
            throw new OauthError('invalid_client', 'This server does not know this client.');
          }
          const tokens =
            grantType === 'authorization_code'
              ? await grants.exchangeCode({
                  code: need('code'),
                  clientId,
                  redirectUri: need('redirect_uri'),
                  verifier: need('code_verifier'),
                  resource: asked.resource,
                })
              : await grants.refresh({
                  refreshToken: need('refresh_token'),
                  clientId,
                  scope: asked.scope,
                  resource: asked.resource,
                });
          return reply.header('pragma', 'no-cache').send(tokens);
        }),
      );
    },
  });

export default createOauthPlugin();
