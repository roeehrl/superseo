/** The official client of the protocol against an endpoint in memory. For tests alone. */
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';

export interface OfficialClientOptions {
  /** The address of the endpoint, such as `https://api.superseo.example/mcp`. */
  readonly url: string;
  readonly fetch: typeof fetch;
  readonly token?: string;
  /** `2026-07-28`, or the sessions of the clients before it. */
  readonly age?: 'new' | 'old';
}

export async function connectOfficialClient(options: OfficialClientOptions): Promise<Client> {
  const client = new Client(
    { name: 'Official client', version: '1' },
    options.age === 'old' ? {} : { versionNegotiation: { mode: { pin: '2026-07-28' } } },
  );
  const { token } = options;
  await client.connect(
    new StreamableHTTPClientTransport(new URL(options.url), {
      fetch: options.fetch,
      ...(token === undefined ? {} : { requestInit: { headers: { authorization: `Bearer ${token}` } } }),
    }),
  );
  return client;
}
