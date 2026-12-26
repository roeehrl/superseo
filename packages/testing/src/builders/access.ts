/** Sessions, agent logins and their tokens. Chapter 27 section 3. */
import type { ApiTokens, McpClients, McpLogins, Sessions } from '@superseo/db';
import type { Build, Given } from './build.ts';
import { hashOfToken } from './tenancy.ts';

const day = 86_400_000;

/** `value` is what the cookie holds. */
export const buildSession = (build: Build, value: string, values: Given<Sessions, 'identity_id'>) =>
  build.row('sessions', {
    app: 'app',
    id_hash: hashOfToken(value),
    signed_in_with: 'google',
    device_name: 'Safari on a Mac',
    signed_in_at: build.at(),
    last_used_at: build.at(),
    expires_at: build.at(30 * day),
    ...values,
  });

export function buildMcpClient(build: Build, values: Given<McpClients> = {}) {
  const n = build.next();
  return build.row('mcp_clients', {
    server: 'main',
    client_id: `https://agent${n}.example/client.json`,
    registered_by: 'metadata_document',
    name: `Agent ${n}`,
    redirect_uris: ['http://127.0.0.1/callback'],
    is_verified: true,
    ...values,
  });
}

/** An active login. `client_id` is the id of the row of `mcp_clients`. */
export const buildLogin = (build: Build, values: Given<McpLogins, 'client_id' | 'identity_id' | 'org_id'>) =>
  build.row('mcp_logins', {
    server: 'main',
    level: 'operate',
    state: 'active',
    approved_at: build.at(),
    expires_at: build.at(30 * day),
    redirect_uri: 'http://127.0.0.1/callback',
    resource: 'https://api.superseo.example/mcp',
    code_challenge: 'c'.repeat(43),
    ...values,
  });

/** The access token of a login. A script's token takes `kind: 'script'`, a `label` and no `login_id`. */
export const buildApiToken = (
  build: Build,
  value: string,
  values: Given<ApiTokens, 'identity_id' | 'org_id'>,
) =>
  build.row('api_tokens', {
    kind: 'access',
    token_hash: hashOfToken(value),
    server: 'main',
    level: 'operate',
    expires_at: build.at(3_600_000),
    ...values,
  });
