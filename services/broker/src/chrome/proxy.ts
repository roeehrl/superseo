/**
 * The only way out of a session's browser. It resolves each name itself, refuses private, local and reserved
 * addresses, webmail and the platform's own hosts, and connects to the very address that it looked at, so a name
 * that points elsewhere a moment later changes nothing (24 section 10, "Never allowed").
 *
 * The allow-list is about pages: which page, frame or tab opens is decided on the control channel and by the
 * browser's policy. A page's own pictures and scripts come from anywhere else in public, through here.
 */
import { createServer, request as httpRequest, type IncomingMessage, type Server } from 'node:http';
import { connect as netConnect, type Socket } from 'node:net';
import type { Duplex } from 'node:stream';
import type { Clock } from '@superseo/api-contract/primitives';
import { isClosedAddress, neverOpened } from '@superseo/guardrails/browser';

export interface Reach {
  resolve(host: string): Promise<readonly string[]>;
  connect(to: { readonly host: string; readonly address: string; readonly port: number }): Socket;
}

export const overTheNetwork = (resolve: Reach['resolve']): Reach => ({
  resolve,
  connect: ({ address, port }) => netConnect({ host: address, port }),
});

export interface SessionProxy {
  /** Its socket: a file, so that a jail with no network reaches it, and only the jail that it is laid into. */
  readonly path: string;
  /** How many connections it refused. */
  readonly refused: number;
  close(): Promise<void>;
}

const connectsWithinMs = 20_000;

export async function createProxy(options: {
  readonly reach: Reach;
  readonly platform_hosts: readonly string[];
  readonly pace: Clock;
  /** Where the socket is made. Its folder is the session's own. */
  readonly path: string;
}): Promise<SessionProxy> {
  const { reach, platform_hosts, pace, path } = options;
  const open = new Set<Duplex>();
  let refused = 0;
  const keep = <Kind extends Duplex>(socket: Kind): Kind => {
    open.add(socket);
    socket.on('close', () => open.delete(socket));
    socket.on('error', () => socket.destroy());
    return socket;
  };

  /** A socket to the host, or null when nothing may go there or nothing is there. */
  async function dial(host: string, port: number): Promise<Socket | 'refused' | 'unreachable'> {
    const name = host.replace(/^\[|\]$/g, '');
    const never = neverOpened(`https://${name.includes(':') ? `[${name}]` : name}/`, platform_hosts);
    if (!never.ok) return 'refused';
    let addresses: readonly string[];
    try {
      addresses = await reach.resolve(name);
    } catch {
      return 'unreachable';
    }
    // One closed address among several is reason enough: a public site has none.
    if (addresses.some(isClosedAddress)) return 'refused';
    for (const address of addresses) {
      const socket = keep(reach.connect({ host: name, address, port }));
      const over = new AbortController();
      pace.wait(connectsWithinMs, over.signal).then(
        () => socket.destroy(),
        () => {},
      );
      const isUp = await new Promise<boolean>((resolve) => {
        socket.once('connect', () => resolve(true));
        socket.once('close', () => resolve(false));
      });
      over.abort();
      if (isUp) return socket;
    }
    return 'unreachable';
  }
  const statusOf = (why: 'refused' | 'unreachable') => {
    if (why === 'refused') refused += 1;
    return why === 'refused' ? 403 : 502;
  };

  const server: Server = createServer((request, response) => {
    void (async () => {
      const url = URL.parse(request.url ?? '');
      if (url === null || url.protocol !== 'http:') {
        response.writeHead(400).end();
        return;
      }
      const port = Number(url.port || 80);
      const socket = await dial(url.hostname, port);
      if (typeof socket === 'string') {
        response.writeHead(statusOf(socket)).end();
        return;
      }
      const headers = { ...request.headers };
      delete headers['proxy-connection'];
      delete headers['proxy-authorization'];
      const onward = httpRequest(
        { createConnection: () => socket, method: request.method, path: url.pathname + url.search, headers },
        (answer: IncomingMessage) => {
          response.writeHead(answer.statusCode ?? 502, answer.headers);
          answer.pipe(response);
        },
      );
      onward.on('error', () => (response.headersSent ? response.destroy() : response.writeHead(502).end()));
      response.on('close', () => onward.destroy());
      request.pipe(onward);
    })().catch(() => response.destroy());
  });
  server.on('connect', (request, client: Duplex, head: Buffer) => {
    keep(client);
    void (async () => {
      const [, host = '', port = '443'] = /^(.*?)(?::(\d+))?$/.exec(request.url ?? '') ?? [];
      const socket = await dial(host, Number(port));
      if (typeof socket === 'string') {
        client.end(`HTTP/1.1 ${statusOf(socket)} Refused\r\nContent-Length: 0\r\n\r\n`);
        return;
      }
      client.write('HTTP/1.1 200 Connection Established\r\n\r\n');
      if (head.length > 0) socket.write(head);
      socket.pipe(client);
      client.pipe(socket);
      client.on('close', () => socket.destroy());
      socket.on('close', () => client.destroy());
    })().catch(() => client.destroy());
  });
  server.on('connection', keep);
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(path, resolve);
  });
  return {
    path,
    get refused() {
      return refused;
    },
    async close() {
      const closed = new Promise<void>((resolve) => server.close(() => resolve()));
      for (const socket of open) socket.destroy();
      await closed;
    },
  };
}
