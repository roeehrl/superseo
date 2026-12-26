/** What the server publishes so that a client can find its way: RFC 9728 and RFC 8414. */
import type { Server } from '@superseo/api-contract/ops';
import { directoryPath, resourceOf } from './addresses.ts';
import { scopesOf } from './levels.ts';

export const resourceMetadataPath = '/.well-known/oauth-protected-resource/mcp';
export const directoryMetadataPath = `/.well-known/oauth-protected-resource${directoryPath}`;

/** `resource` is the address that the client calls, which it compares (RFC 9728 section 3.3). */
export const resourceMetadata = (server: Server, apiOrigin: string, resource = resourceOf(apiOrigin)) => ({
  resource,
  resource_name: server === 'main' ? 'SuperSEO' : 'SuperSEO admin',
  authorization_servers: [apiOrigin],
  scopes_supported: scopesOf(server),
  bearer_methods_supported: ['header'],
});

export const serverMetadata = (server: Server, apiOrigin: string) => ({
  issuer: apiOrigin,
  authorization_endpoint: `${apiOrigin}/oauth/authorize`,
  token_endpoint: `${apiOrigin}/oauth/token`,
  registration_endpoint: `${apiOrigin}/oauth/register`,
  scopes_supported: scopesOf(server),
  response_types_supported: ['code'],
  response_modes_supported: ['query'],
  grant_types_supported: ['authorization_code', 'refresh_token'],
  code_challenge_methods_supported: ['S256'],
  token_endpoint_auth_methods_supported: ['none'],
  client_id_metadata_document_supported: true,
  authorization_response_iss_parameter_supported: true,
});
