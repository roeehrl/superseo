/**
 * What stands in front of the programs in production: HTTPS and HTTP/2 for every name of the installation, each
 * sent on to the program behind it. Here it also stands for the two sites outside that a person's browser
 * visits: Google's page and the file store.
 */
import { once } from 'node:events';
import { request as ask, type IncomingMessage, type OutgoingHttpHeaders } from 'node:http';
import { createSecureServer, type Http2ServerRequest, type Http2ServerResponse } from 'node:http2';
import { type AddressInfo, connect, type Socket } from 'node:net';
import { origins } from './addresses.ts';
import { makeCertificate } from './certificate.ts';

/** A program on this machine that speaks plain HTTP. */
export interface Program {
  readonly port: number;
  /** Headers that the edge sets, in the place of the program's own. */
  readonly headers?: ReadonlyMap<string, string>;
}
/** A site outside, played by a function. */
export type Site = (request: Request) => Promise<Response>;

export interface Edge {
  /** What Chromium has to be started with, so that every name leads here and no other leads anywhere. */
  readonly browserArguments: readonly string[];
  /**
   * The browser's way to the net. The names of the test go straight to this machine. All others are sent to a
   * proxy that is none, this edge, so that a page cannot reach outside, whatever proxy the environment has.
   */
  readonly browserProxy: { readonly server: string; readonly bypass: string };
  close(): Promise<void>;
}

/** They are about one connection, and HTTP/2 has none of them. */
const ofOneConnection = new Set([
  'connection',
  'keep-alive',
  'proxy-connection',
  'transfer-encoding',
  'upgrade',
]);
const carried = (headers: Readonly<Record<string, string | string[] | undefined>>): OutgoingHttpHeaders =>
  Object.fromEntries(
    Object.entries(headers).filter(
      ([name, value]) => value !== undefined && !name.startsWith(':') && !ofOneConnection.has(name),
    ),
  );

export async function startEdge(options: {
  readonly programs: ReadonlyMap<string, Program>;
  readonly sites: ReadonlyMap<string, Site>;
}): Promise<Edge> {
  const { programs, sites } = options;
  const names = Object.values(origins).map((origin) => new URL(origin).host);
  const { key, cert, fingerprint } = makeCertificate(names);
  const sockets = new Set<Socket>();

  const forwarded = (request: Http2ServerRequest | IncomingMessage, host: string) => ({
    ...carried(request.headers),
    host,
    'x-forwarded-for': request.socket.remoteAddress ?? '127.0.0.1',
    'x-forwarded-proto': 'https',
  });

  function toProgram(
    program: Program,
    host: string,
    request: Http2ServerRequest,
    response: Http2ServerResponse,
  ) {
    const onward = ask(
      {
        host: '127.0.0.1',
        port: program.port,
        method: request.method,
        path: request.url,
        headers: forwarded(request, host),
        agent: false,
      },
      (back) => {
        response.writeHead(back.statusCode ?? 502, {
          ...carried(back.headers),
          ...Object.fromEntries(program.headers ?? []),
        });
        // An event stream has headers long before it has a body.
        response.stream?.uncork();
        back.pipe(response);
        back.on('error', () => response.destroy());
      },
    );
    onward.on('error', () => {
      if (response.headersSent) response.destroy();
      else response.writeHead(502).end();
    });
    // The page closed its stream, or left while the program still worked.
    response.on('close', () => onward.destroy());
    request.pipe(onward);
  }

  async function toSite(
    site: Site,
    host: string,
    request: Http2ServerRequest,
    response: Http2ServerResponse,
  ) {
    const parts: Buffer[] = [];
    for await (const part of request) parts.push(part as Buffer);
    const body = Buffer.concat(parts);
    const headers = new Headers();
    for (const [name, value] of Object.entries(carried(request.headers))) headers.set(name, String(value));
    const answer = await site(
      new Request(`https://${host}${request.url}`, {
        method: request.method,
        headers,
        ...(body.length === 0 ? {} : { body: new Uint8Array(body) }),
      }),
    );
    response.writeHead(answer.status, Object.fromEntries(answer.headers));
    response.end(Buffer.from(await answer.arrayBuffer()));
  }

  const server = createSecureServer({ key, cert, allowHTTP1: true }, (request, response) => {
    const host = request.authority || (request.headers.host ?? '');
    const program = programs.get(host);
    const site = sites.get(host);
    if (program !== undefined) toProgram(program, host, request, response);
    else if (site !== undefined) {
      toSite(site, host, request, response).catch((error: unknown) => {
        process.stderr.write(`The fake of ${host} failed: ${String(error)}\n`);
        response.writeHead(500).end();
      });
    } else response.writeHead(421).end();
  });

  // A browser opens a WebSocket over a connection of HTTP/1.1.
  server.on('upgrade', (request: IncomingMessage, socket: Socket, first: Buffer) => {
    const host = request.headers.host ?? '';
    const program = programs.get(host);
    if (program === undefined) {
      socket.destroy();
      return;
    }
    const onward = connect(program.port, '127.0.0.1', () => {
      const headers = { ...forwarded(request, host), connection: 'Upgrade', upgrade: 'websocket' };
      const lines = Object.entries(headers).map(([name, value]) => `${name}: ${String(value)}`);
      onward.write(`GET ${request.url} HTTP/1.1\r\n${lines.join('\r\n')}\r\n\r\n`);
      onward.write(first);
      onward.pipe(socket).pipe(onward);
    });
    onward.on('error', () => socket.destroy());
    socket.on('error', () => onward.destroy());
    socket.on('close', () => onward.destroy());
  });
  server.on('secureConnection', (socket) => {
    sockets.add(socket);
    socket.on('error', () => {});
    socket.on('close', () => sockets.delete(socket));
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const { port } = server.address() as AddressInfo;

  return {
    browserArguments: [
      `--host-resolver-rules=${names.map((name) => `MAP ${name}:443 127.0.0.1:${port}`).join(',')},MAP * ~NOTFOUND,EXCLUDE 127.0.0.1`,
      `--ignore-certificate-errors-spki-list=${fingerprint}`,
    ],
    browserProxy: { server: `http://127.0.0.1:${port}`, bypass: names.join(',') },
    async close() {
      const closed = once(server, 'close');
      server.close();
      for (const socket of sockets) socket.destroy();
      await closed;
    },
  };
}
