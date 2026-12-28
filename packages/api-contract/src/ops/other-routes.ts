/**
 * The second list of the registry: routes that a plain call cannot carry, each with what covers it. Chapter
 * 01 section 2 and chapter 20 section 5. The parity test holds every route of a server against the registry
 * and against this list. In `path`, `:x` is one part and `*` is the rest of the address.
 */
import type { Server } from './contract.ts';

export interface OtherRoute {
  readonly key: string;
  readonly path: string;
  readonly methods: readonly ('GET' | 'POST' | 'DELETE' | 'HEAD')[];
  readonly servers: readonly Server[];
  readonly why: string;
  readonly covered_by: string;
}

const both = ['main', 'admin'] as const;

export const otherRoutes = [
  {
    key: 'event_stream',
    path: '/v1/stream',
    methods: ['GET'],
    servers: both,
    why: 'A stream',
    covered_by: 'superseo_watch, and `event.list` reads the same events by cursor',
  },
  {
    key: 'download',
    path: '/v1/files/:id',
    methods: ['GET', 'HEAD'],
    servers: both,
    why: 'Bytes, not an answer',
    covered_by: 'superseo_file, after `file.get`',
  },
  {
    key: 'live_browser_view',
    path: '/v1/browser-sessions/:id/live',
    methods: ['GET'],
    servers: ['main'],
    why: "A stream of the person's own session",
    covered_by: '`browser.frame_get` for one frame. The stream is watched in the page',
  },
  {
    key: 'chat_stream',
    path: '/v1/chat-runs/:id/stream',
    methods: ['GET'],
    servers: ['main'],
    why: 'A stream',
    covered_by: '`chat.send` answers with a run id, and superseo_wait returns the reply',
  },
  {
    key: 'sign_in',
    path: '/auth/*',
    methods: ['GET', 'POST'],
    servers: both,
    why: 'They make the session that a call needs',
    covered_by: '`SignIn`. Never an agent',
  },
  {
    key: 'oauth',
    path: '/oauth/*',
    methods: ['GET', 'POST'],
    servers: both,
    why: "The protocol's own routes",
    covered_by: "The MCP client. The person's part is `mcp.login_approve` or `mcp.login_refuse`",
  },
  {
    key: 'oauth_metadata',
    path: '/.well-known/*',
    methods: ['GET'],
    servers: both,
    why: "The protocol's own routes",
    covered_by: 'The MCP client',
  },
  {
    key: 'mcp',
    path: '/mcp',
    methods: ['GET', 'POST', 'DELETE'],
    servers: both,
    why: 'The protocol itself. Every tool runs an operation through the pipeline',
    covered_by: 'The tools',
  },
  {
    key: 'mcp_directory',
    path: '/mcp/directory',
    methods: ['GET', 'POST', 'DELETE'],
    servers: ['main'],
    why: 'The protocol itself, with the tools that a public directory of connectors takes',
    covered_by: 'The tools',
  },
  {
    key: 'opt_out',
    path: '/u/:token',
    methods: ['GET', 'POST'],
    servers: ['main'],
    why: 'A public route for recipients, with no caller',
    covered_by: 'Chapter 14 section 7',
  },
  {
    key: 'short_link',
    path: '/l/:code',
    methods: ['GET', 'HEAD'],
    servers: ['main'],
    why: 'A public route for visitors',
    covered_by: 'Chapter 15 section 15',
  },
  {
    key: 'edge_host',
    path: '/edge/host',
    methods: ['GET'],
    servers: ['main'],
    why: "Only the platform's own edge asks it, before it takes a certificate for a customer's name",
    covered_by: 'Chapter 14 section 7 and chapter 25 section 4',
  },
  {
    key: 'provider_notice',
    path: '/hooks/:provider',
    methods: ['POST'],
    servers: ['main'],
    why: 'Signed by the provider, with no caller',
    covered_by: 'The connector that receives them',
  },
  {
    key: 'connection_return',
    path: '/connect/:provider/return',
    methods: ['GET'],
    servers: ['main'],
    why: "The provider's own return address after a consent, which `connection.connect` started",
    covered_by: '`Connections`. Never an agent',
  },
  {
    key: 'runner',
    path: '/runner',
    methods: ['GET'],
    servers: ['main'],
    why: 'One outbound connection from the runner, with its own protocol',
    covered_by: 'Chapter 24 section 11',
  },
  {
    key: 'broker',
    path: '/broker',
    methods: ['GET'],
    servers: ['main'],
    why: 'The cloud broker dials in, with the same protocol as a runner',
    covered_by: 'Chapter 25 section 1',
  },
  {
    key: 'openapi',
    path: '/v1/openapi.json',
    methods: ['GET'],
    servers: both,
    why: 'The description of the operations themselves',
    covered_by: '`mcp.operation_list` and `mcp.operation_get`',
  },
  {
    key: 'health',
    path: '/healthz',
    methods: ['GET', 'HEAD'],
    servers: both,
    why: 'No caller',
    covered_by: 'Monitoring',
  },
  {
    key: 'ready',
    path: '/readyz',
    methods: ['GET', 'HEAD'],
    servers: both,
    why: 'No caller',
    covered_by: 'Monitoring',
  },
  {
    key: 'version',
    path: '/version',
    methods: ['GET', 'HEAD'],
    servers: both,
    why: 'No caller',
    covered_by: 'Monitoring',
  },
] as const satisfies readonly OtherRoute[];

/** The entry that a route of a server belongs to, or undefined for a route that is on neither list. */
export function otherRouteOf(server: Server, method: string, path: string): OtherRoute | undefined {
  const parts = path.split('/');
  return (otherRoutes as readonly OtherRoute[]).find(
    (route) =>
      route.servers.includes(server) &&
      (route.methods as readonly string[]).includes(method) &&
      matches(route.path.split('/'), parts),
  );
}

function matches(pattern: readonly string[], parts: readonly string[]): boolean {
  if (pattern.at(-1) === '*') {
    const start = pattern.slice(0, -1);
    return parts.length >= pattern.length && start.every((part, index) => part === parts[index]);
  }
  return (
    pattern.length === parts.length &&
    pattern.every((part, index) => part === parts[index] || part.startsWith(':'))
  );
}
