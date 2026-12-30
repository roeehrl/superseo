/**
 * The sites of a test: pages of our own on this machine, under names that a site could have. The names are looked
 * up in a table of the test, so that no request ever leaves the machine.
 */
import { execFileSync } from 'node:child_process';
import { createHash, createPublicKey, X509Certificate } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer as createPlain, type IncomingMessage, type ServerResponse } from 'node:http';
import { createServer as createSecure } from 'node:https';
import { type AddressInfo, connect } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Reach } from '../src/chrome/proxy.ts';

export interface Asked {
  readonly host: string;
  readonly path: string;
  readonly method: string;
  readonly body: string;
  readonly cookie: string;
  readonly headers: IncomingMessage['headers'];
}
export interface Answer {
  readonly status?: number;
  readonly headers?: Readonly<Record<string, string | string[]>>;
  readonly body?: string;
}
/** The page of an address, `forum.example/path`. Left out: 404. */
export type Pages = (asked: Asked) => Answer | string | null | Promise<Answer | string | null>;

/** Reserved for documentation of nothing: a public address that is never dialled. */
const publicAddress = '93.184.215.14';

const html = (body: string, title = 'A page') =>
  /<html/i.test(body)
    ? body
    : `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${title}</title></head><body>${body}</body></html>`;
export const pageOf = html;

export async function createSite(pages: Pages) {
  const dir = mkdtempSync(join(tmpdir(), 'broker-site-'));
  const [key, cert] = [join(dir, 'key.pem'), join(dir, 'cert.pem')];
  execFileSync(
    'openssl',
    [
      ...[
        'req',
        '-x509',
        '-newkey',
        'ec',
        '-pkeyopt',
        'ec_paramgen_curve:prime256v1',
        '-nodes',
        '-days',
        '30',
      ],
      ...[
        '-subj',
        '/CN=site.example',
        '-addext',
        'subjectAltName=DNS:*.example,DNS:*.other.example,DNS:*.r2.cloudflarestorage.com,DNS:accounts.google.com',
      ],
      ...['-keyout', key, '-out', cert],
    ],
    { stdio: 'ignore' },
  );
  const certificate = readFileSync(cert, 'utf8');
  const spki = createPublicKey(
    new X509Certificate(certificate).publicKey.export({ format: 'pem', type: 'spki' }),
  ).export({ format: 'der', type: 'spki' });
  const pin = createHash('sha256').update(spki).digest('base64');

  const asked: Asked[] = [];
  const names = new Map<string, readonly string[]>();
  let serve = pages;

  async function answer(request: IncomingMessage, response: ServerResponse): Promise<void> {
    const parts: Buffer[] = [];
    for await (const part of request) parts.push(part as Buffer);
    const one: Asked = {
      host: (request.headers.host ?? '').replace(/:\d+$/, ''),
      path: request.url ?? '/',
      method: request.method ?? 'GET',
      body: Buffer.concat(parts).toString('latin1'),
      cookie: request.headers.cookie ?? '',
      headers: request.headers,
    };
    asked.push(one);
    const given = await serve(one);
    if (given === null) {
      response.writeHead(404, { 'content-type': 'text/html' }).end(html('Nothing here', 'Not found'));
      return;
    }
    const { status = 200, headers = {}, body = '' } = typeof given === 'string' ? { body: given } : given;
    response
      .writeHead(status, {
        'content-type': 'text/html; charset=utf-8',
        ...(headers as Record<string, string>),
      })
      .end(headers['content-type'] === undefined ? html(body) : body);
  }
  const on = (request: IncomingMessage, response: ServerResponse) => {
    answer(request, response).catch(() => response.destroy());
  };
  const secure = createSecure({ key: readFileSync(key), cert: certificate }, on);
  const plain = createPlain(on);
  for (const server of [secure, plain]) {
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  }
  rmSync(dir, { recursive: true, force: true });
  const portOf = (server: typeof plain | typeof secure) => (server.address() as AddressInfo).port;

  /** What was dialled, by name. */
  const dialled: string[] = [];
  const reach: Reach = {
    async resolve(host) {
      const known = names.get(host);
      if (known !== undefined) return known;
      if (host.endsWith('.example')) return [publicAddress];
      throw new Error('There is no such name');
    },
    connect({ host, port }) {
      dialled.push(host);
      return connect({ host: '127.0.0.1', port: portOf(port === 443 ? secure : plain) });
    },
  };
  return {
    reach,
    dialled,
    asked,
    /** Only for the certificate of this very server. */
    flags: [`--ignore-certificate-errors-spki-list=${pin}`],
    /** For a program that is no browser, and where the two servers listen. */
    certificate,
    ports: { secure: portOf(secure), plain: portOf(plain) },
    /** Where a name points. */
    point(host: string, ...addresses: string[]): void {
      names.set(host, addresses);
    },
    serve(other: Pages): void {
      serve = other;
    },
    askedFor: (path: string) => asked.filter((one) => one.path.split('?')[0] === path),
    async close(): Promise<void> {
      for (const server of [secure, plain]) {
        server.closeAllConnections();
        await new Promise<void>((resolve) => server.close(() => resolve()));
      }
    },
  };
}
export type Site = Awaited<ReturnType<typeof createSite>>;
